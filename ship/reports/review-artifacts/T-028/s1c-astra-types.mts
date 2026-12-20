import type * as S from "@yaarian/shared"
import type { z } from "zod"
type Check<T extends true> = T
type Eq<T,U> = [T] extends [U] ? [U] extends [T] ? true : false : false
type Update<T> = T extends {type:"consent.updated"} ? { v:2, eventId:S.EventId, type:"consent.updated", offer:S.CallConsentOffer } : T extends {v:1} ? Omit<T,"v"> & {v:2} : never
type Types = [Check<Eq<S.ServerEventV2,Update<S.ServerEvent>>>, Check<Eq<S.ServerEventV2["type"],S.ServerEventType>>,Check<Eq<S.ServerEventV2['v'],2>>,Check<Eq<S.CallConsentOffer,{friendshipId:S.FriendshipId,mine:boolean,mutual:boolean,warmedUp:boolean,receipt:S.ConsentReceipt}>>,Check<Eq<S.CallConsentConfirm,{receipt:string}>>,Check<Eq<S.CallConsentConfirmed,{revision:number}>>,Check<Eq<S.CallConsentConfirmError,{error:S.CallConsentConfirmErrorCode}>>]
declare const event:S.ServerEventV2
if(event.type==="chat.message") event.message
if(event.type==="consent.updated") {
 event.offer.receipt
 // @ts-expect-error
 event.offer.revision
 // @ts-expect-error
 event.state
}
