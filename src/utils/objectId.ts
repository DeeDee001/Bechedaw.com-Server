import { ObjectId } from "mongodb";
import { badRequest } from "./errors";

export function toObjectId(id: string, label = "ID"): ObjectId {
  if (!ObjectId.isValid(id)) {
    throw badRequest(`Invalid ${label} format`);
  }
  return new ObjectId(id);
}

export function buildUserIdQuery(userId: string) {
  if (ObjectId.isValid(userId)) {
    return { $or: [{ _id: new ObjectId(userId) }, { _id: userId as unknown as ObjectId }] };
  }
  return { _id: userId as unknown as ObjectId };
}
