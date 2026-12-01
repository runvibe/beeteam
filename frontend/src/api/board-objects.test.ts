import {it,expect,vi} from "vitest";
import {createBoardObjectsApi} from "./board-objects";
vi.mock("@/features/board-canvas/binary-draft-store",()=>({binaryDraftStore:{get:async()=>new Blob(["image"],{type:"image/png"})}}));
it("uploads multipart without a JSON header and preserves idempotency",async()=>{
 const fetch=vi.fn(async(_url:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify({object:{id:"one"}}),{status:201}));
 const api=createBoardObjectsApi({fetch:fetch as never});
 await api.write({operation:"image",key:"immutable",boardId:"board",revision:0,body:{frame:{x:0},style:{},alt:"hello",lockAspect:true},blobRef:{id:"draft",hash:"hash",size:5,name:"image.png",type:"image/png"}});
 const init=fetch.mock.calls[0]![1] as RequestInit;expect(init.body).toBeInstanceOf(FormData);expect(new Headers(init.headers).has("Content-Type")).toBe(false);expect(new Headers(init.headers).get("Idempotency-Key")).toBe("immutable");
});
