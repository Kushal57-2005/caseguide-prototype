# CaseGuide — AI Legal Information Assistant

CaseGuide is a full-stack AI legal information and research assistant designed for Indian users. It pairs a clean, editorial React web interface with an Express/MongoDB backend and a FastAPI Retrieval-Augmented Generation (RAG) microservice to deliver plain-language legal explanations, statutory citations, action plans, and warnings.

> [!IMPORTANT]
> **Current Legal Scope & Focus:** CaseGuide currently focuses **exclusively on Indian Traffic Laws and Motor Vehicle Acts** (including the Motor Vehicles Act, 1988 and its amendments, traffic violations and penalties, driving licence and vehicle registration rules, road accident compensation claims before the MACT, and related transport regulations). Support for additional domains of Indian law may be added in future releases.

---

## Documentation Index

| Document | Scope | Path |
| --- | --- | --- |
| **Main Overview** | Architecture, current legal focus, monorepo setup, quick start | [README.md](README.md) |
| **Frontend Documentation** | React + Vite UI, components, state/context, API client, theming | [client/README.md](client/README.md) |
| **Backend Documentation** | Express REST API, MongoDB models, RAG integration, auth, tests | [server/README.md](server/README.md) |

---

## Architecture Overview

CaseGuide is organized as a two-part application in this repository plus an external AI RAG microservice:

```text
+-----------------------+       REST / JSON (JWT)       +------------------------+
|   Frontend (client/)  | <---------------------------> |   Backend (server/)    |
|  React 19 + Vite      |                               |  Express + Mongoose    |
+-----------------------+                               +-----------+------------+
                                                                    |
                                           +------------------------+------------------------+
                                           |                                                 |
                                           v                                                 v
                            +------------------------------+                  +-----------------------------+
                            |      MongoDB Database        |                  |  FastAPI RAG Microservice   |
                            |  Users, Chats, Messages      |                  |  ChromaDB + NVIDIA Nemotron |
                            +------------------------------+                  +-----------------------------+
```

- **Frontend (`client/`):** React 19 + Vite application featuring email/password with Mailjet 6-digit OTP verification, Google OAuth authentication, searchable conversation history, Light/Dark/System themes, a Motor Vehicle Law-focused prompt experience, and structured legal answer cards (executive summary, legal analysis, expandable statutory excerpts, court precedents, step-by-step action plans, and warnings).
- **Backend (`server/`):** Node.js (ESM) + Express API managing user authentication (JWT, Mailjet Email OTP verification, Google OAuth 2.0), persistent chat threads, rate limiting, admin PDF document ingestion forwarding, and structured response validation/normalization. Includes an offline `MOCK_LLM=true` mode for local development and testing without external AI calls.
- **AI Microservice (External FastAPI RAG):** Handles dense vector retrieval from indexed statutory PDFs (ChromaDB) and structured legal answer generation using NVIDIA Nemotron.

---

## Repository Structure

```text
caseGuide-prototype/
├── client/                  # React + Vite frontend application
│   ├── public/              # Static assets (logo, icons, favicon)
│   ├── src/
│   │   ├── components/      # UI components (Sidebar, ChatView, LegalAnswerCard, etc.)
│   │   ├── context/         # AuthContext & ThemeContext
│   │   ├── services/        # REST API client (api.js)
│   │   ├── App.jsx          # Main application shell
│   │   └── main.jsx         # React entry point
│   ├── .env.example         # Frontend environment template
│   ├── package.json         # Frontend dependencies & scripts
│   └── README.md            # Frontend documentation
├── server/                  # Node.js + Express backend API
│   ├── src/
│   │   ├── config/          # Environment loader & MongoDB connection
│   │   ├── controllers/     # Auth & chat route handlers
│   │   ├── middleware/      # JWT auth, admin auth, rate limiters, error handler
│   │   ├── models/          # Mongoose schemas (User, Chat, Message)
│   │   ├── routes/          # /api/health, /api/auth, /api/chats, /api/documents
│   │   ├── services/        # FastAPI RAG client, NVIDIA NIM & mock fallback
│   │   ├── tests/           # Vitest unit & API test suite
│   │   ├── utils/           # LLM JSON parsing & Zod schema validation
│   │   ├── app.js           # Express app factory
│   │   └── index.js         # Server bootstrap & graceful shutdown
│   ├── .env.example         # Backend environment template
│   ├── test-e2e.js          # End-to-end verification script
│   ├── package.json         # Backend dependencies & scripts
│   └── README.md            # Backend documentation
├── package.json             # Root monorepo scripts (concurrently)
└── README.md                # Main project documentation
```

---

## Quick Start

### Prerequisites

- **Node.js** (v18+ recommended) and **npm**
- **MongoDB** (local instance at `mongodb://127.0.0.1:27017/caseguide` or MongoDB Atlas URI)
- Optional: Access to the FastAPI RAG microservice (or run with `MOCK_LLM=true` for offline/mock testing)

### 1. Install Dependencies

From the repository root:

```bash
npm run install:all
```

This installs dependencies for the root workspace, `server/`, and `client/`.

### 2. Configure Environment Variables

Create `.env` files from the provided examples:

- **Backend (`server/.env`):** Copy `server/.env.example` and update `MONGODB_URI`, `JWT_SECRET`, `AI_SERVICE_URL`, `ADMIN_API_KEY`, `MOCK_LLM`, Mailjet Email OTP settings (`MAILJET_API_KEY`, `MAILJET_API_SECRET`, `MAILJET_SENDER_EMAIL`, `MAILJET_SENDER_NAME`), and (optionally for Google Sign-In) `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL`. See [server/README.md](server/README.md) for all variables.
- **Frontend (`client/.env`):** Copy `client/.env.example` and ensure `VITE_API_URL` points to your backend (default: `http://localhost:5000/api`).

### 3. Run Development Servers

Start both the Express backend (`http://localhost:5000`) and Vite frontend (`http://localhost:5173`) concurrently from the root:

```bash
npm run dev
```

Or run them individually:

```bash
npm run dev:server   # Starts backend with nodemon
npm run dev:client   # Starts Vite dev server
```

### 4. Run Tests

Run the backend unit and API test suite from the root:

```bash
npm run test:server
```

---

## Tech Stack Summary

- **Frontend:** React 19, Vite 8, `react-markdown`, `remark-gfm`, `lucide-react`, Oxlint
- **Backend:** Node.js (ES Modules), Express 4, Mongoose 8, JWT (`jsonwebtoken`), `bcryptjs`, Axios, Multer, Helmet, `express-rate-limit`, Zod, Vitest
- **AI / RAG:** External FastAPI RAG microservice (ChromaDB + NVIDIA Nemotron), with built-in mock fallback support

---

## Disclaimer

CaseGuide provides AI-generated **legal information and research**, not formal legal advice or advocate representation. Users should verify statutory provisions against official gazettes and consult a qualified advocate for courtroom filings or case-specific legal counsel.
