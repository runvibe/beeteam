//! Runtime voice reservations. Lock order: conversation gate, then UnitOfWork.
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, Weak},
};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};
use uuid::Uuid;

#[derive(Clone, Default)]
pub struct ConversationActivity(Arc<Mutex<HashMap<Uuid, Weak<AsyncMutex<usize>>>>>);
impl ConversationActivity {
    pub async fn lock(&self, id: Uuid) -> OwnedMutexGuard<usize> {
        let gate = {
            let mut map = self.0.lock().unwrap();
            map.retain(|_, value| value.strong_count() > 0);
            if let Some(gate) = map.get(&id).and_then(Weak::upgrade) {
                gate
            } else {
                let gate = Arc::new(AsyncMutex::new(0));
                map.insert(id, Arc::downgrade(&gate));
                gate
            }
        };
        gate.lock_owned().await
    }
}

/// Keeps the gate alive until a known terminal voice outcome. No automatic release
/// on uncertain results: the owning recording must finish its final durable flush.
pub struct VoiceReservation(Arc<AsyncMutex<usize>>);
impl VoiceReservation {
    pub fn acquire(mut guard: OwnedMutexGuard<usize>) -> Self {
        *guard += 1;
        Self(OwnedMutexGuard::mutex(&guard).clone())
    }
    pub async fn release(self) {
        *self.0.lock().await -= 1;
    }
}
