import {createTransport,type HttpOptions} from "./http-transport";
import {createWorkerTransport} from "./worker-transport";
import type {BoardText,TextSummary,TextWrite,Conversion} from "@/features/board-text/types";
export function createBoardTextsApi(options:HttpOptions={}) {
 const baseUrl=(options.baseUrl??"/api/v2").replace(/\/$/,"").replace(/\/v1$/,"/v2");
 const request=options.expectedAppVersion?createWorkerTransport({...options,baseUrl}).request:createTransport({...options,baseUrl});
 return {
  get:(id:string)=>request<BoardText>(`/board-texts/${encodeURIComponent(id)}`),
  list:(board:string,offset=0,state="active",signal?:AbortSignal)=>request<{items:TextSummary[];hasMore:boolean;nextOffset:number|null}>(`/boards/${encodeURIComponent(board)}/texts?limit=500&offset=${offset}&state=${state}`,{signal}),
  write:(p:TextWrite)=>request<BoardText|Conversion>(p.operation==="create"?`/boards/${encodeURIComponent(p.boardId)}/texts`:`/board-texts/${encodeURIComponent(p.textId!)}${p.operation==="update"?"":`/${p.operation}`}`,{method:p.operation==="update"?"PATCH":"POST",headers:{"Idempotency-Key":p.key,...(p.version===undefined?{}:{"If-Match":`"${p.version}"`})},body:JSON.stringify(p.body)}),
 };
}
export type BoardTextsApi=ReturnType<typeof createBoardTextsApi>;
