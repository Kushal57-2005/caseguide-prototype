# CaseGuide Backend (`server/`)

The CaseGuide backend is a Node.js (ES Modules) + Express.js + MongoDB REST API server. It handles user authentication, persistent multi-turn chat sessions, rate limiting, administrative PDF document forwarding, and integration with the external FastAPI RAG microservice.

> [!IMPORTANT]
> **Current Legal Scope & Focus:** In production RAG mode (`MOCK_LLM=false`), CaseGuide's indexed knowledge base and query pipeline currently focus **exclusively on Indian Traffic Laws and Motor Vehicle Acts** (such as the Motor Vehicles Act, 1988 and its amendments, traffic penalties, licensing, vehicle registration, and MACT compensation claims). Fallback normalization in `aiService.js` and `chatController.js` reflects this `Motor Vehicle Law` scope; broader Indian legal domains may be introduced in future releases.

For full-stack setup and frontend details, see the [Main README](../README.md) and [Frontend Documentation](../client/README.md).

---

## Tech Stack

- **Runtime & Framework:** Node.js (ESM), Express 4 (`express`)
- **Database:** MongoDB with Mongoose 8 (`mongoose`)
- **Authentication & Security:** `jsonwebtoken` (7-day JWT), `bcryptjs`, `helmet`, `cors`, `express-rate-limit`
- **External Microservice & File Handling:** `axios`, `multer` (in-memory PDF uploads up to 30 MB), `form-data`
- **LLM & Schema Validation:** `openai` (NVIDIA NIM client in `llm.js`), `zod` (`parseModelJson.js`)
- **Testing & Dev Tooling:** `vitest`, `nodemon`, `dotenv`

---

## Directory Structure

```text
server/
├── src/
│   ├── config/
│   │   ├── db.js                # Mongoose connection manager
│   │   └── env.js               # Centralized environment config loader
│   ├── controllers/
│   │   ├── authController.js    # register, login, getMe
│   │   └── chatController.js    # Chat CRUD, message history, askQuestion & RAG orchestration
│   ├── middleware/
│   │   ├── adminAuth.js         # requireAdmin (X-Admin-Key header or admin role)
│   │   ├── auth.js              # requireAuth (JWT Bearer token verification)
│   │   ├── errorHandler.js      # Centralized JSON error formatter
│   │   └── rateLimiter.js       # globalLimiter, authLimiter, askLimiter
│   ├── models/
│   │   ├── Chat.js              # Chat session schema (userId, title, timestamps)
│   │   ├── EmailOtp.js          # Hashed 6-digit OTP schema with TTL expiration
│   │   ├── Message.js           # Message schema (chatId, role, structuredResponse, answer, latencyMs)
│   │   └── User.js              # User schema (name, email, passwordHash, googleId, isEmailVerified)
│   ├── routes/
│   │   ├── authRoutes.js        # /api/auth/*
│   │   ├── chatRoutes.js        # /api/chats/*
│   │   ├── documentRoutes.js    # /api/documents/*
│   │   └── healthRoutes.js      # /api/health
│   ├── services/
│   │   ├── aiService.js         # Axios client for FastAPI RAG + response validator/normalizer
│   │   ├── emailService.js      # Mailjet v3.1 transactional email & branded OTP template
│   │   ├── llm.js               # NVIDIA NIM / OpenAI SDK service & retry logic
│   │   ├── mockLegalAnswers.js  # Offline mock answers for development/unit tests
│   │   └── otpService.js        # Cryptographic 6-digit OTP generation, HMAC hashing & verification
│   ├── tests/
│   │   ├── aiService.test.js
│   │   ├── auth.test.js
│   │   ├── chatApi.test.js
│   │   ├── emailOtp.test.js
│   │   ├── googleAuth.test.js
│   │   ├── llm.test.js
│   │   └── parseModelJson.test.js
│   ├── utils/
│   │   └── parseModelJson.js    # <think>/fence stripping & Zod LegalAnswerSchema validation
│   ├── app.js                   # Express app factory (security, CORS, routes, error handling)
│   └── index.js                 # Server entry point & graceful shutdown
├── .env.example
├── package.json
├── test-e2e.js                  # Live end-to-end verification script
└── README.md
```

---

## Data Models

### `User` (`src/models/User.js`)
- `name` (`String`, required, max 100 chars)
- `email` (`String`, required, unique, lowercase, regex-validated)
- `passwordHash` (`String | null`, optional for Google OAuth-only users)
- `googleId` (`String`, unique sparse index for Google OAuth accounts)
- `authProvider` (`'local' | 'google' | 'both'`, default `'local'`)
- `avatar` (`String | null`, optional profile photo URL)
- `isEmailVerified` (`Boolean`, default `true` for legacy/OAuth compatibility; enforced on registration & access)
- `emailVerifiedAt` (`Date | null`)
- `createdAt` (`Date`, default `Date.now`)

### `EmailOtp` (`src/models/EmailOtp.js`)
- `email` (`String`, required, lowercase, indexed)
- `otpHash` (`String`, required, salted HMAC-SHA256 digest — plaintext OTP is never stored)
- `otpSalt` (`String`, required random 16-byte hex salt)
- `attempts` (`Number`, default `0`, max `5`)
- `invalidated` (`Boolean`, default `false`)
- `verifiedAt` (`Date | null`)
- `lastSentAt` (`Date`, enforces 60s resend cooldown)
- `expiresAt` (`Date`, 5-minute TTL index `{ expireAfterSeconds: 0 }`)
- `createdAt` (`Date`, default `Date.now`)

### `Chat` (`src/models/Chat.js`)
- `userId` (`ObjectId` ref `User`, required, indexed)
- `title` (`String`, default `'New Legal Query'`, max 150 chars)
- `timestamps: true` (`createdAt`, `updatedAt`)

### `Message` (`src/models/Message.js`)
- `chatId` (`ObjectId` ref `Chat`, required, indexed)
- `role` (`'user' | 'assistant'`, required)
- `content` (`String`, required)
- `structuredResponse` (`Mixed`, full payload from FastAPI RAG or mock adapter)
- `status` (`String`, e.g., `'ANSWERED'`, `'FALLBACK'`, `'PARTIAL_ANSWER'`, `'INSUFFICIENT_EVIDENCE'`)
- `answer` (`Mixed`, backward-compatible structured answer object)
- `model` (`String`)
- `latencyMs` (`Number`)
- `error` (`String | null`)
- `createdAt` (`Date`, default `Date.now`)

---

## API Endpoints

All endpoints are mounted under `/api` (global rate limit: **300 requests / 15 minutes** per IP).

### Health (`/api/health`)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns server uptime, MongoDB connection status, and FastAPI AI microservice connectivity (`aiService.checkHealth()`). |

### Authentication (`/api/auth`)

Protected by `authLimiter` (**30 requests / 15 minutes**), `otpSendLimiter` (**10 requests / 15 minutes** per IP+email), and `otpVerifyLimiter` (**20 attempts / 15 minutes** per IP+email).

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/send-otp` | Public | Validates email, enforces 60s cooldown, invalidates prior OTPs, stores salted HMAC-SHA256 OTP hash (5m expiry), and sends branded Mailjet email. |
| `POST` | `/api/auth/verify-otp` | Public | Verifies 6-digit OTP (max 5 attempts, 5m expiry, single-use) and returns a 15-minute `verificationToken`. |
| `POST` | `/api/auth/resend-otp` | Public | Invalidates previous OTPs, enforces 60s cooldown & rate limits, and dispatches a fresh 6-digit OTP via Mailjet. |
| `POST` | `/api/auth/register` | Public | Registers a new user (`name`, `email`, `password` min 6 chars, `verificationToken` when verification is enforced) and returns a 7-day JWT. |
| `POST` | `/api/auth/login` | Public | Authenticates credentials with `bcryptjs`, blocks unverified accounts (`403`), and returns a 7-day JWT. |
| `GET` | `/api/auth/me` | `Bearer` JWT | Returns the authenticated user's profile (`id`, `name`, `email`, `avatar`, `authProvider`, `isEmailVerified`, `createdAt`). |
| `GET` | `/api/auth/google/status` | Public | Reports whether `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are configured (`{ enabled: boolean }`). |
| `GET` | `/api/auth/google` | Public | Initiates Google OAuth 2.0 Authorization Code flow with a signed 10-minute `state` JWT. |
| `GET` | `/api/auth/google/callback` | Public | Exchanges Google authorization code, verifies OpenID profile, links/creates user, and redirects to `${CLIENT_ORIGIN}/#token=...`. |
| `POST` | `/api/auth/google` | Public | Verifies a Google ID token (`credential` / `idToken`) via Google `tokeninfo`, links/creates user, and returns a 7-day JWT. |

### Chats & Legal Queries (`/api/chats`)

All routes require `Authorization: Bearer <token>`.

| Method | Path | Rate Limit | Description |
| --- | --- | --- | --- |
| `GET` | `/api/chats` | Global | Lists all chats owned by the user, sorted by `updatedAt` descending. |
| `POST` | `/api/chats` | Global | Creates a new chat session (defaults title to `'New Legal Query'`). |
| `PATCH` / `PUT` / `POST` | `/api/chats/:id` or `/api/chats/:id/rename` | Global | Renames an existing user-owned chat (max 150 chars). |
| `DELETE` | `/api/chats/:id` | Global | Deletes a chat and cascades deletion to all associated `Message` documents. |
| `GET` | `/api/chats/:id/messages` | Global | Returns the chat metadata and chronologically sorted message history. |
| `POST` | `/api/chats/:id/ask` | `askLimiter` (15/min per user) | Submits `{ question, retryMessageId? }` (max 1000 chars), passes conversation history to FastAPI RAG (or mock mode), persists messages, auto-titles generic chats, and rolls back newly created user messages if AI processing fails. |

### Document Management (`/api/documents`)

Interfaces with the external FastAPI ChromaDB document store.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/documents` | `Bearer` JWT | Lists indexed legal documents from the FastAPI RAG store. |
| `POST` | `/api/documents/upload` | `Bearer` JWT + Admin (`X-Admin-Key` or `role === 'admin'`) | Accepts multipart/form-data (`file` field, PDF only, max 30 MB) and forwards to FastAPI `/api/documents/upload` (120s timeout). |
| `DELETE` | `/api/documents/:document_id` | `Bearer` JWT + Admin | Deletes an indexed document from the FastAPI RAG store. |

---

## AI Service Integration & Fallback Modes

1. **Live FastAPI RAG Mode (`MOCK_LLM=false`):**
   - `chatController.askQuestion` invokes `aiService.sendLegalChat()` (`POST /api/chat/` on `AI_SERVICE_URL`) with `top_k: 5` and prior `conversation_history`.
   - `validateStructuredRAGResponse()` validates standard `StructuredRAGResponse` payloads and normalizes FastAPI `FallbackResponse` payloads (`{ status: 'fallback', response, sources }`) into the unified UI structure.
   - `handleAxiosError()` translates timeouts (`504`, including Render cold starts), unreachable hosts (`503`), validation errors (`422`), and rate limits (`429`) into retry-friendly responses.

2. **Offline / Mock Mode (`MOCK_LLM=true`):**
   - `chatController.askQuestion` calls `generateLegalAdvice()` in `src/services/llm.js`, which returns curated responses from `src/services/mockLegalAnswers.js` mapped into the `StructuredRAGResponse` shape without calling external APIs.
   - When `llm.js` is called directly with `MOCK_LLM=false`, it targets NVIDIA NIM via the OpenAI SDK and validates JSON via `src/utils/parseModelJson.js` (stripping `<think>` blocks and markdown fences, with a single automatic retry on malformed JSON).

---

## Security & Configuration

- **CORS (`src/app.js`):** Permits `CLIENT_ORIGIN`, `http://localhost:5173`, `http://127.0.0.1:5173`, and non-browser requests without an `Origin` header.
- **HTTP Headers & Body Limits:** Uses `helmet()` and limits JSON/URL-encoded payloads to `1mb`.
- **Environment Variables (`server/.env.example`):**

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | Express server port |
| `NODE_ENV` | `development` | Environment mode (`development` includes error stack details) |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed frontend origin for CORS |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/caseguide` | MongoDB connection string |
| `JWT_SECRET` | `caseguide_dev_secret_key_change_in_production_982347` | Secret key for signing 7-day JWT tokens |
| `GOOGLE_CLIENT_ID` | `""` | Google OAuth 2.0 Client ID from Google Cloud Console |
| `GOOGLE_CLIENT_SECRET` | `""` | Google OAuth 2.0 Client Secret from Google Cloud Console |
| `GOOGLE_CALLBACK_URL` | `http://localhost:5000/api/auth/google/callback` | Authorized redirect URI registered in Google Cloud Console |
| `MAILJET_API_KEY` | `""` | Mailjet API Key for sending transactional OTP emails |
| `MAILJET_API_SECRET` | `""` | Mailjet API Secret for Mailjet Send API v3.1 |
| `MAILJET_SENDER_EMAIL` | `""` | Verified sender email address in Mailjet |
| `MAILJET_SENDER_NAME` | `CaseGuide` | Sender display name shown in OTP emails |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | Enforces email OTP verification prior to completing registration |
| `NVIDIA_API_KEY` | `""` | NVIDIA NIM API key (used by `llm.js` when live) |
| `NVIDIA_BASE_URL` | `https://integrate.api.nvidia.com/v1` | NVIDIA NIM OpenAI-compatible base URL |
| `NVIDIA_MODEL` | `nvidia/nemotron-3-ultra-550b-a55b` | Nemotron model identifier |
| `ENABLE_THINKING` | `false` | Toggles model `<think>` reasoning flag in `llm.js` |
| `AI_SERVICE_URL` | `https://caseguide-fastapi-backend.onrender.com` | External FastAPI RAG microservice URL |
| `AI_SERVICE_TIMEOUT_MS` | `60000` | Request timeout (ms) for FastAPI queries |
| `AI_SERVICE_API_KEY` | `""` | Optional `X-API-Key` sent to the FastAPI microservice |
| `ADMIN_API_KEY` | `caseguide_admin_secret_key` | Required `X-Admin-Key` header for admin document upload/delete |
| `MOCK_LLM` | `true` | Enables offline mock mode when `true` |

---

## Running & Testing

Run from `server/` (or via root workspace scripts):

```bash
npm install          # Install backend dependencies
npm run dev          # Start server with nodemon (auto-reload)
npm start            # Start server with node
npm test             # Run Vitest unit & API test suite (src/tests/*.test.js)
node test-e2e.js     # Run live E2E checks against http://localhost:5000/api
```
