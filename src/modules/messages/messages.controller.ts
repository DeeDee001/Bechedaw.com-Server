import { Request, Response } from "express";
import { getCollection } from "../../config/db";
import { ListingDoc, MessageDoc, UserDoc } from "../../types";
import { badRequest, notFound } from "../../utils/errors";
import { buildUserIdQuery, toObjectId } from "../../utils/objectId";

export async function sendMessage(req: Request, res: Response) {
  const { listingId, receiverId, content } = req.body;
  const listingObjId = toObjectId(listingId, "listing ID");

  if (receiverId === req.user!.id) {
    throw badRequest("You cannot message yourself");
  }

  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({ _id: listingObjId });
  if (!listing) throw notFound("Listing not found");

  const messagesCol = await getCollection<Omit<MessageDoc, "_id">>("messages");
  const now = new Date();
  const doc: Omit<MessageDoc, "_id"> = {
    listingId: listingObjId,
    senderId: req.user!.id,
    receiverId,
    content,
    isRead: false,
    createdAt: now,
  };

  const result = await messagesCol.insertOne(doc);
  res.status(201).json({
    success: true,
    data: {
      ...doc,
      _id: String(result.insertedId),
      listingId: String(listingObjId),
    },
  });
}

export async function getMyConversations(req: Request, res: Response) {
  const myId = req.user!.id;
  const messagesCol = await getCollection<MessageDoc>("messages");
  const all = await messagesCol
    .find({ $or: [{ senderId: myId }, { receiverId: myId }] })
    .sort({ createdAt: -1 })
    .toArray();

  const threadMap = new Map<
    string,
    {
      listingId: string;
      peerId: string;
      lastMessage: MessageDoc;
      unreadCount: number;
    }
  >();

  for (const msg of all) {
    const peerId = msg.senderId === myId ? msg.receiverId : msg.senderId;
    const key = `${String(msg.listingId)}:${peerId}`;
    const existing = threadMap.get(key);
    const isUnread = msg.receiverId === myId && !msg.isRead;
    if (!existing) {
      threadMap.set(key, {
        listingId: String(msg.listingId),
        peerId,
        lastMessage: msg,
        unreadCount: isUnread ? 1 : 0,
      });
    } else if (isUnread) {
      existing.unreadCount += 1;
    }
  }

  const [listingsCol, usersCol] = await Promise.all([
    getCollection<ListingDoc>("listings"),
    getCollection<UserDoc>("users"),
  ]);

  const threads = await Promise.all(
    Array.from(threadMap.values()).map(async (t) => {
      const [listing, peer] = await Promise.all([
        listingsCol.findOne({ _id: toObjectId(t.listingId) }),
        usersCol.findOne(buildUserIdQuery(t.peerId)),
      ]);
      return {
        listingId: t.listingId,
        listingTitle: listing?.title || "Listing",
        listingImage: listing?.images?.[0] || "",
        listingPrice: listing?.price || 0,
        peerId: t.peerId,
        peerName: peer?.businessName || peer?.name || "Community Member",
        peerImage: peer?.profileImage || peer?.image || "",
        lastMessage: t.lastMessage.content,
        lastMessageAt: t.lastMessage.createdAt,
        unreadCount: t.unreadCount,
      };
    })
  );

  res.json({ success: true, data: threads });
}

export async function getThreadMessages(req: Request, res: Response) {
  const listingObjId = toObjectId(String(req.params.listingId), "listing ID");
  const peerId = String(req.params.peerId);
  const myId = req.user!.id;

  const messagesCol = await getCollection<MessageDoc>("messages");
  const messages = await messagesCol
    .find({
      listingId: listingObjId,
      $or: [
        { senderId: myId, receiverId: peerId },
        { senderId: peerId, receiverId: myId },
      ],
    })
    .sort({ createdAt: 1 })
    .toArray();

  await messagesCol.updateMany(
    {
      listingId: listingObjId,
      senderId: peerId,
      receiverId: myId,
      isRead: false,
    },
    { $set: { isRead: true } }
  );

  res.json({
    success: true,
    data: messages.map((m) => ({
      ...m,
      _id: String(m._id),
      listingId: String(m.listingId),
    })),
  });
}
