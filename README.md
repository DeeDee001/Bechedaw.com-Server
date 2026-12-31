# Bechedaw.com — Server API

Backend REST API for **Bechedaw.com**, a verified community buy-and-sell marketplace for pre-owned goods. Built with Express.js, TypeScript, MongoDB (native driver + aggregation pipelines), BetterAuth JWT verification (`jose` JWKS), Stripe Checkout, and Google Gemini AI.

## Live URL
- Production API URL: _(Add deployed backend URL after deployment)_
- Client Web URL: _(Add deployed frontend URL after deployment)_

## Key Features
- **Modular Architecture**: Separate modules for `users`, `sellerApplications`, `categories`, `listings`, `orders`, `payments`, `reviews`, `analytics`, `assistant`, `messages`, and `admin`.
- **BetterAuth JWT & RBAC Verification**: Verifies BetterAuth-issued JWTs via JWKS (`jose`) and enforces `admin`, `seller` (approved only), and `user` access controls with live database ban/status checks.
- **Advanced Search & Pagination**: MongoDB `$regex`, `$gte`/`$lte`, `$in`, `$or`, sorting, and pagination on `/api/listings`.
- **Stripe Payment Processing**: Server-side price lookup, Checkout Session creation, server-side verification, idempotent `payments` recording, and Stripe webhook support.
- **MongoDB Aggregation Analytics**: Aggregation pipelines (`$match`, `$group`, `$lookup`, `$project`, `$sort`) powering User, Seller, and Admin dashboards.
- **Bechedaw AI Shopping Assistant**: Grounded Gemini API integration on `/api/assistant/chat` using live active inventory without leaking sensitive fields.

## Environment Variables (`.env`)
Keep `.env` out of version control and configure these keys before running:
- `PORT` (e.g. `5000`)
- `NODE_ENV` (`development` or `production`)
- `MONGODB_URI` (MongoDB connection string)
- `MONGODB_DB_NAME` (e.g. `bechedaw`)
- `CLIENT_URL` (Frontend URL, e.g. `http://localhost:3000`)
- `BETTER_AUTH_URL` (Frontend BetterAuth base URL, e.g. `http://localhost:3000`)
- `BETTER_AUTH_JWKS_URL` (e.g. `http://localhost:3000/api/auth/jwks`)
- `STRIPE_SECRET_KEY` (Stripe secret key `sk_test_...`)
- `STRIPE_WEBHOOK_SECRET` (Stripe webhook signing secret `whsec_...`)
- `GEMINI_API_KEY` (Google Gemini API key)
- `GEMINI_MODEL` (e.g. `gemini-3.5-flash-lite`)

## Test Credentials (After Seeding)
| Role | Email | Password |
| :--- | :--- | :--- |
| Admin | `admin@bechedaw.com` | `Password123` |
| Approved Seller | `seller@bechedaw.com` | `Password123` |
| Buyer (User) | `buyer@bechedaw.com` | `Password123` |

## NPM Packages Used
- `express`, `cors`, `cookie-parser`, `dotenv`
- `mongodb`
- `jose`
- `stripe`
- `@google/genai`
- `zod`
- `typescript`, `tsx`, `@types/express`, `@types/cors`, `@types/node`, `@types/cookie-parser`

## Scripts
```bash
npm run dev       # Start development server with tsx watch
npm run build     # Compile TypeScript to dist/
npm start         # Run compiled production server
npm run seed      # Seed categories, demo roles, listings, and sample review
```
