import { ObjectId } from "mongodb";
import { connectDB } from "../config/db";
import { env } from "../config/env";

const CATEGORIES = [
  {
    name: "Electronics",
    description: "Laptops, cameras, audio gear, and everyday tech tested for reliability.",
    image: "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=800&q=80",
    isActive: true,
  },
  {
    name: "Mobile Phones",
    description: "Pre-owned smartphones, tablets, and verified accessories.",
    image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80",
    isActive: true,
  },
  {
    name: "Furniture",
    description: "Solid wood desks, ergonomic chairs, bookshelves, and home decor.",
    image: "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=800&q=80",
    isActive: true,
  },
  {
    name: "Vehicles",
    description: "Well-maintained motorcycles, bicycles, and commuter scooters.",
    image: "https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=800&q=80",
    isActive: true,
  },
  {
    name: "Books",
    description: "Academic textbooks, literature, engineering guides, and e-readers.",
    image: "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=800&q=80",
    isActive: true,
  },
  {
    name: "Fashion",
    description: "Watches, jackets, traditional attire, and gently worn accessories.",
    image: "https://images.unsplash.com/photo-1489987707025-afc232f7ea0f?auto=format&fit=crop&w=800&q=80",
    isActive: true,
  },
  {
    name: "Home Appliances",
    description: "Refrigerators, coffee makers, air purifiers, and kitchen tools.",
    image: "https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=800&q=80",
    isActive: true,
  },
];

async function tryRegisterViaBetterAuth(payload: {
  name: string;
  email: string;
  password: string;
  role: string;
}) {
  const base = env.betterAuthUrl.replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: base,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.warn(`BetterAuth signup HTTP ${res.status} for ${payload.email}: ${errText}`);
    }
    return res.ok;
  } catch (err) {
    console.warn(
      `Cannot reach ${base} for ${payload.email}:`,
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

async function seed() {
  if (!env.mongodbUri) {
    console.error("Please configure MONGODB_URI in .env before running seed.");
    process.exit(1);
  }

  const db = await connectDB();
  const now = new Date();

  // 1. Ensure demo users exist (best when client BetterAuth server is running)
  const demoAccounts = [
    {
      name: "Tariq Mahmud (Admin)",
      email: "admin@bechedaw.com",
      password: "Password123",
      role: "admin",
      sellerStatus: undefined,
      address: "Banani, Dhaka",
      phone: "+8801711000001",
    },
    {
      name: "Rafiqul Islam",
      email: "seller@bechedaw.com",
      password: "Password123",
      role: "seller",
      sellerStatus: "approved",
      businessName: "Dhaka Tech & Goods",
      businessDescription: "Verified pre-owned electronics, laptops, and accessories in Dhaka.",
      address: "Dhanmondi 27, Dhaka",
      phone: "+8801711000002",
    },
    {
      name: "Nusrat Jahan",
      email: "buyer@bechedaw.com",
      password: "Password123",
      role: "user",
      sellerStatus: undefined,
      address: "Uttara Sector 7, Dhaka",
      phone: "+8801711000003",
    },
  ];

  const usersCol = db.collection("users");
  for (const acc of demoAccounts) {
    const existing = await usersCol.findOne({ email: acc.email });
    if (!existing) {
      await tryRegisterViaBetterAuth({
        name: acc.name,
        email: acc.email,
        password: acc.password,
        role: acc.role === "seller" ? "seller" : "user",
      });
    }
    const found = await usersCol.findOne({ email: acc.email });
    if (found) {
      await usersCol.updateOne(
        { _id: found._id },
        {
          $set: {
            role: acc.role,
            ...(acc.sellerStatus ? { sellerStatus: acc.sellerStatus } : {}),
            ...(acc.businessName ? { businessName: acc.businessName } : {}),
            ...(acc.businessDescription
              ? { businessDescription: acc.businessDescription }
              : {}),
            address: acc.address,
            phone: acc.phone,
            isBanned: false,
            updatedAt: now,
          },
        }
      );
    } else {
      console.warn(
        `Could not auto-register ${acc.email} (ensure Next.js client is running at ${env.betterAuthUrl} for BetterAuth signup, or register via /register).`
      );
    }
  }

  const sellerUser = await usersCol.findOne({ email: "seller@bechedaw.com" });
  const buyerUser = await usersCol.findOne({ email: "buyer@bechedaw.com" });
  const sellerId = sellerUser ? String(sellerUser._id) : "seed-seller-001";
  const buyerId = buyerUser ? String(buyerUser._id) : "seed-buyer-001";

  // Reassign placeholder seed IDs if accounts were registered on a later seed run
  if (sellerUser) {
    await Promise.all([
      db
        .collection("listings")
        .updateMany({ sellerId: "seed-seller-001" }, { $set: { sellerId } }),
      db
        .collection("orders")
        .updateMany({ sellerId: "seed-seller-001" }, { $set: { sellerId } }),
      db
        .collection("reviews")
        .updateMany({ sellerId: "seed-seller-001" }, { $set: { sellerId } }),
    ]);
  }
  if (buyerUser) {
    await Promise.all([
      db
        .collection("orders")
        .updateMany({ buyerId: "seed-buyer-001" }, { $set: { buyerId } }),
      db
        .collection("reviews")
        .updateMany(
          { reviewerId: "seed-buyer-001" },
          { $set: { reviewerId: buyerId } }
        ),
    ]);
  }

  // 2. Seed Categories
  const categoriesCol = db.collection("categories");
  const categoryMap = new Map<string, ObjectId>();

  for (const cat of CATEGORIES) {
    const existing = await categoriesCol.findOne({ name: cat.name });
    if (existing) {
      categoryMap.set(cat.name, existing._id);
    } else {
      const inserted = await categoriesCol.insertOne({ ...cat, createdAt: now });
      categoryMap.set(cat.name, inserted.insertedId);
    }
  }

  // 3. Upsert rich demo listings across all categories, cities, and conditions
  const listingsCol = db.collection("listings");
  {
    const sampleListings = [
      {
        title: "iPhone 13 128GB Midnight - Factory Unlocked",
        description:
          "Used carefully for 11 months with 89% battery health. Original box, unused Lightning cable, and screen protector included. No dents or repair history.",
        images: [
          "https://images.unsplash.com/photo-1632661674596-df8be070a5c5?auto=format&fit=crop&w=900&q=80",
          "https://images.unsplash.com/photo-1592750475338-74b7b21085ab?auto=format&fit=crop&w=900&q=80",
        ],
        price: 28500,
        categoryId: categoryMap.get("Mobile Phones")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 184,
      },
      {
        title: "Apple MacBook Air M1 (8GB / 256GB SSD)",
        description:
          "Space Gray MacBook Air M1 in spotless condition. Cycle count 62, battery health 94%. Ideal for software development, editing, and university coursework.",
        images: [
          "https://images.unsplash.com/photo-1611186871348-b1ce696e52c9?auto=format&fit=crop&w=900&q=80",
          "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=900&q=80",
        ],
        price: 68000,
        categoryId: categoryMap.get("Electronics")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 241,
      },
      {
        title: "Solid Segun Wood Study & Work Desk (4ft x 2ft)",
        description:
          "Handcrafted Chittagong teak wood desk with two soft-close drawers. Minor surface polish mark on corner, sturdy joints, ideal for home office.",
        images: [
          "https://images.unsplash.com/photo-1518455027359-f3f8164ba6bd?auto=format&fit=crop&w=900&q=80",
        ],
        price: 11500,
        categoryId: categoryMap.get("Furniture")!,
        condition: "used",
        location: "Chattogram",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 96,
      },
      {
        title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones",
        description:
          "Includes original carrying case, 3.5mm cable, and flight adapter. Ear cushions replaced last month; ANC and multipoint Bluetooth work flawlessly.",
        images: [
          "https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?auto=format&fit=crop&w=900&q=80",
        ],
        price: 16800,
        categoryId: categoryMap.get("Electronics")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 152,
      },
      {
        title: "Trek Marlin 5 Mountain Bike - Size M (29-inch)",
        description:
          "Hydraulic disc brakes, Shimano Tourney drivetrain, recently tuned at Banani Bike Shop. Includes helmet and front rechargeable headlight.",
        images: [
          "https://images.unsplash.com/photo-1576435728678-68d0fbf94e91?auto=format&fit=crop&w=900&q=80",
        ],
        price: 34000,
        categoryId: categoryMap.get("Vehicles")!,
        condition: "used",
        location: "Sylhet",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 119,
      },
      {
        title: "Ergonomic Mesh Office Chair with Lumbar Support",
        description:
          "Breathable mesh back, adjustable headrest, 3D armrests, and smooth tilt lock. Barely used for 4 months before relocating.",
        images: [
          "https://images.unsplash.com/photo-1580480055273-228ff5388ef8?auto=format&fit=crop&w=900&q=80",
        ],
        price: 9200,
        categoryId: categoryMap.get("Furniture")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 74,
      },
      {
        title: "Kindle Paperwhite 11th Gen (16GB, Warm Light)",
        description:
          "Glare-free 6.8-inch display with USB-C charging and magnetic fabric cover. Zero scratches on screen.",
        images: [
          "https://images.unsplash.com/photo-1592496431122-2349e0fbc666?auto=format&fit=crop&w=900&q=80",
        ],
        price: 12500,
        categoryId: categoryMap.get("Books")!,
        condition: "like-new",
        location: "Rajshahi",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 88,
      },
      {
        title: "Canon EOS M50 Mark II + 15-45mm Kit Lens",
        description:
          "Low shutter count (~3,400). Great for YouTube, portraits, and travel photography. Comes with extra LP-E12 battery and 64GB SD card.",
        images: [
          "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=900&q=80",
        ],
        price: 49500,
        categoryId: categoryMap.get("Electronics")!,
        condition: "refurbished",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 165,
      },
      {
        title: "Seiko 5 Automatic Mechanical Watch - Olive Dial",
        description:
          "Classic 38mm stainless steel case, exhibition caseback, keeps accurate time. Includes spare leather strap.",
        images: [
          "https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=900&q=80",
        ],
        price: 11800,
        categoryId: categoryMap.get("Fashion")!,
        condition: "used",
        location: "Chattogram",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 64,
      },
      {
        title: "DeLonghi Espresso & Cappuccino Maker (EC685)",
        description:
          "Slim stainless steel espresso machine with steam wand and portafilter. Descaled monthly and works like new.",
        images: [
          "https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=900&q=80",
        ],
        price: 19500,
        categoryId: categoryMap.get("Home Appliances")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 81,
      },
      {
        title: "Samsung Galaxy Tab S7 FE (Wi-Fi + S Pen)",
        description:
          "12.4-inch display with original S Pen included. Excellent for digital note-taking and reading PDFs.",
        images: [
          "https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=900&q=80",
        ],
        price: 31000,
        categoryId: categoryMap.get("Mobile Phones")!,
        condition: "used",
        location: "Khulna",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 57,
      },
      {
        title: "Complete Clean Code & System Design Book Bundle (4 Books)",
        description:
          "Includes Designing Data-Intensive Applications, Clean Code, Refactoring, and The Pragmatic Programmer in crisp paperback condition.",
        images: [
          "https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&w=900&q=80",
        ],
        price: 2600,
        categoryId: categoryMap.get("Books")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 112,
      },
      {
        title: "Keychron K2 V2 Wireless Mechanical Keyboard (Brown Switch)",
        description:
          "Hot-swappable RGB mechanical keyboard with Mac & Windows keycaps, USB-C braided cable, and original box.",
        images: [
          "https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=900&q=80",
        ],
        price: 6800,
        categoryId: categoryMap.get("Electronics")!,
        condition: "new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 93,
      },
      {
        title: "Vintage Denim Sherpa Jacket - Men's Size L",
        description:
          "Warm fleece-lined denim jacket worn twice last winter. Clean stitching and brass buttons.",
        images: [
          "https://images.unsplash.com/photo-1551537482-f2075a1d41f2?auto=format&fit=crop&w=900&q=80",
        ],
        price: 2400,
        categoryId: categoryMap.get("Fashion")!,
        condition: "like-new",
        location: "Sylhet",
        sellerId,
        status: "pending",
        isFeatured: false,
        views: 12,
      },
      {
        title: "Samsung Galaxy S23 256GB Phantom Black (BTRC Verified)",
        description:
          "Compact flagship with Snapdragon 8 Gen 2, spotless AMOLED display, and original Spigen case included.",
        images: [
          "https://images.unsplash.com/photo-1610945415295-d9bbf067e59c?auto=format&fit=crop&w=900&q=80",
        ],
        price: 54000,
        categoryId: categoryMap.get("Mobile Phones")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 205,
      },
      {
        title: "Dell UltraSharp 27-inch 4K USB-C Hub Monitor",
        description:
          "Factory-calibrated IPS display with 90W USB-C power delivery, height-adjustable stand, zero dead pixels.",
        images: [
          "https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=900&q=80",
        ],
        price: 38500,
        categoryId: categoryMap.get("Electronics")!,
        condition: "refurbished",
        location: "Chattogram",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 134,
      },
      {
        title: "Minimalist 3-Seater Linen Sofa - Oatmeal Beige",
        description:
          "Removable washable linen covers, solid mahogany legs, comfortable medium-firm cushions from a smoke-free apartment.",
        images: [
          "https://images.unsplash.com/photo-1540574163026-643ea20ade25?auto=format&fit=crop&w=900&q=80",
        ],
        price: 26500,
        categoryId: categoryMap.get("Furniture")!,
        condition: "used",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 147,
      },
      {
        title: "Xiaomi Mi Air Purifier 4 Compact (HEPA Filter 80%)",
        description:
          "Quiet bedroom air purifier with app control and PM2.5 sensor. Ideal for Dhaka dust and allergy relief.",
        images: [
          "https://images.unsplash.com/photo-1585771724684-38269d6639fd?auto=format&fit=crop&w=900&q=80",
        ],
        price: 8900,
        categoryId: categoryMap.get("Home Appliances")!,
        condition: "like-new",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 76,
      },
      {
        title: "Yamaha F310 Acoustic Guitar with Padded Gig Bag",
        description:
          "Great beginner-to-intermediate dreadnought acoustic guitar with freshly strung phosphor bronze strings.",
        images: [
          "https://images.unsplash.com/photo-1510915361894-db8b60106cb1?auto=format&fit=crop&w=900&q=80",
        ],
        price: 10500,
        categoryId: categoryMap.get("Electronics")!,
        condition: "used",
        location: "Sylhet",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 68,
      },
      {
        title: "Honda CB Hornet 160R ABS (2022 Model, Dhaka Metro)",
        description:
          "Single-owner commuter motorcycle, 14,200 km driven, digital tax token updated through 2027, serviced at authorized Honda center.",
        images: [
          "https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=900&q=80",
        ],
        price: 145000,
        categoryId: categoryMap.get("Vehicles")!,
        condition: "used",
        location: "Dhaka",
        sellerId,
        status: "active",
        isFeatured: true,
        views: 312,
      },
      {
        title: "Leather Messenger Laptop Bag (15-inch, Full-Grain)",
        description:
          "Brand new handcrafted brown leather satchel with padded 15-inch laptop sleeve and brass buckles.",
        images: [
          "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=900&q=80",
        ],
        price: 4200,
        categoryId: categoryMap.get("Fashion")!,
        condition: "new",
        location: "Rajshahi",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 49,
      },
      {
        title: "Philips 4.1L Digital Air Fryer (HD9252)",
        description:
          "Clean non-stick basket, digital touch presets, used less than 15 times. Saves oil for everyday snacks.",
        images: [
          "https://images.unsplash.com/photo-1585515320310-259814833e62?auto=format&fit=crop&w=900&q=80",
        ],
        price: 7800,
        categoryId: categoryMap.get("Home Appliances")!,
        condition: "like-new",
        location: "Khulna",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 61,
      },
      {
        title: "Wooden 4-Tier Ladder Bookshelf - Walnut Finish",
        description:
          "Compact vertical bookshelf suitable for apartments and dorm rooms. Easy 10-minute assembly.",
        images: [
          "https://images.unsplash.com/photo-1594620302200-9a762244a156?auto=format&fit=crop&w=900&q=80",
        ],
        price: 4800,
        categoryId: categoryMap.get("Furniture")!,
        condition: "new",
        location: "Rajshahi",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 43,
      },
      {
        title: "Google Pixel 7a 128GB Charcoal (Unlocked)",
        description:
          "Super clean camera phone with Tensor G2 chip, 92% battery health, and pre-installed tempered glass.",
        images: [
          "https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80",
        ],
        price: 25500,
        categoryId: categoryMap.get("Mobile Phones")!,
        condition: "refurbished",
        location: "Chattogram",
        sellerId,
        status: "active",
        isFeatured: false,
        views: 108,
      },
    ];

    let firstListingId: ObjectId | null = null;
    for (let idx = 0; idx < sampleListings.length; idx++) {
      const item = sampleListings[idx];
      const existing = await listingsCol.findOne({ title: item.title });
      if (!existing) {
        const inserted = await listingsCol.insertOne({
          ...item,
          createdAt: new Date(now.getTime() - idx * 43200000),
          updatedAt: new Date(now.getTime() - idx * 43200000),
        });
        if (idx === 0) firstListingId = inserted.insertedId;
      } else if (idx === 0) {
        firstListingId = existing._id;
      }
    }

    // 4. Seed sample delivered order + payment + review if none exist
    const existingOrders = await db.collection("orders").countDocuments({});
    if (existingOrders === 0 && firstListingId) {
      const orderResult = await db.collection("orders").insertOne({
        buyerId,
        sellerId,
        listingId: firstListingId,
        amount: 28500,
        status: "delivered",
        paymentStatus: "paid",
        shippingAddress: {
          fullName: "Nusrat Jahan",
          phone: "+8801711000003",
          address: "House 14, Road 9, Uttara Sector 7",
          city: "Dhaka",
          notes: "Call upon arrival",
        },
        createdAt: new Date(now.getTime() - 5 * 86400000),
        updatedAt: new Date(now.getTime() - 2 * 86400000),
      });

      await db.collection("payments").insertOne({
        orderId: orderResult.insertedId,
        transactionId: "pi_seed_bechedaw_001",
        amount: 28500,
        method: "stripe",
        status: "paid",
        gatewayResponse: { seeded: true },
        createdAt: new Date(now.getTime() - 5 * 86400000),
      });

      await db.collection("reviews").insertOne({
        orderId: orderResult.insertedId,
        reviewerId: buyerId,
        sellerId,
        listingId: firstListingId,
        rating: 5,
        comment:
          "Phone arrived in the exact condition described with 89% battery health and original box. Smooth delivery and trustworthy seller.",
        createdAt: new Date(now.getTime() - 1 * 86400000),
      });
    }
  }

  console.log("Seed completed successfully!");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
