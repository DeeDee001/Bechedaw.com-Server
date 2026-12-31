import { Request, Response } from "express";
import { getCollection } from "../../config/db";
import { CategoryDoc, ListingDoc } from "../../types";
import { conflict, notFound } from "../../utils/errors";
import { toObjectId } from "../../utils/objectId";

export async function listCategories(req: Request, res: Response) {
  const includeInactive = req.query.all === "true" && req.user?.role === "admin";
  const matchStage = includeInactive ? {} : { isActive: true };

  const catCol = await getCollection<CategoryDoc>("categories");
  const categories = await catCol
    .aggregate([
      { $match: matchStage },
      {
        $lookup: {
          from: "listings",
          let: { catId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ["$categoryId", "$$catId"] },
                status: { $in: ["active", "approved"] },
                isDeleted: { $ne: true },
              },
            },
            { $count: "count" },
          ],
          as: "listingStats",
        },
      },
      {
        $addFields: {
          listingCount: {
            $ifNull: [{ $arrayElemAt: ["$listingStats.count", 0] }, 0],
          },
        },
      },
      { $project: { listingStats: 0 } },
      { $sort: { name: 1 } },
    ])
    .toArray();

  res.json({
    success: true,
    data: categories.map((c) => ({ ...c, _id: String(c._id) })),
  });
}

export async function getCategoryById(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "category ID");
  const catCol = await getCollection<CategoryDoc>("categories");
  const category = await catCol.findOne({ _id: id });
  if (!category) throw notFound("Category not found");

  res.json({
    success: true,
    data: { ...category, _id: String(category._id) },
  });
}

export async function createCategory(req: Request, res: Response) {
  const { name, description, image, isActive } = req.body;
  const catCol = await getCollection<Omit<CategoryDoc, "_id">>("categories");

  const existing = await catCol.findOne({
    name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
  });
  if (existing) throw conflict("A category with this name already exists");

  const now = new Date();
  const result = await catCol.insertOne({
    name,
    description,
    image,
    isActive: isActive ?? true,
    createdAt: now,
  });

  res.status(201).json({
    success: true,
    message: "Category created successfully",
    data: {
      _id: String(result.insertedId),
      name,
      description,
      image,
      isActive: isActive ?? true,
      createdAt: now,
    },
  });
}

export async function updateCategory(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "category ID");
  const catCol = await getCollection<CategoryDoc>("categories");
  const existing = await catCol.findOne({ _id: id });
  if (!existing) throw notFound("Category not found");

  await catCol.updateOne({ _id: id }, { $set: req.body });
  const updated = await catCol.findOne({ _id: id });

  res.json({
    success: true,
    message: "Category updated successfully",
    data: { ...updated, _id: String(updated!._id) },
  });
}

export async function deleteCategory(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "category ID");
  const catCol = await getCollection<CategoryDoc>("categories");
  const existing = await catCol.findOne({ _id: id });
  if (!existing) throw notFound("Category not found");

  const listingsCol = await getCollection<ListingDoc>("listings");
  const attachedCount = await listingsCol.countDocuments({
    categoryId: id,
    isDeleted: { $ne: true },
  });

  if (attachedCount > 0) {
    throw conflict(
      `Cannot delete "${existing.name}" because ${attachedCount} listing(s) are attached to it`
    );
  }

  await catCol.deleteOne({ _id: id });
  res.json({
    success: true,
    message: "Category deleted successfully",
  });
}
