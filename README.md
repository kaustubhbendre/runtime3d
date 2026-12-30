# Runtime3D 🚀

![Node.js](https://img.shields.io/badge/NODE_JS-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JAVASCRIPT-323330?style=for-the-badge&logo=javascript&logoColor=F7DF1E)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white)
![Vercel](https://img.shields.io/badge/VERCEL-000000?style=for-the-badge&logo=vercel&logoColor=white)

## What is this?

Runtime3D is a universal 3D & 2D runtime architecture visualizer and live data flow simulator. Upload any project folder or `package.json` to automatically map components, trust boundaries, and animated packet flows in an interactive model.

View the [Live Demo](https://runtime3d.vercel.app).

**This project is free and open-source under the MIT License.** You can fork or download this repository to run, customize, or deploy it for your own team. Please don't forget to leave a ⭐ if you like Runtime3D!

![Runtime3D Preview](assets/runtime3d-preview.jpg)

## Features

✅ Open source (MIT licensed — free to use and customize)  
✅ Interactive **3D Isometric Matrix** & **2D Blueprint** toggle views  
✅ Live data packet simulation engine across all nodes & conduits  
✅ Automatic codebase / `package.json` analyzer (CLI + web upload)  
✅ Built-in architecture profiles (React + Supabase RLS, Microservices Cloud, AI Agent Platform)  
✅ **Zero-Trust Security**: PBKDF2-SHA512 hashing, HMAC-SHA256 session tokens, RBAC & adaptive rate limiting  
✅ **OWASP hardening**: input sanitization, CSP, HSTS, `X-Frame-Options: DENY` & path-traversal protection  
✅ Architecture History & **Disaster Recovery Vault** with 1-click Restore & JSON backups  
✅ Admin Governance & Audit Log portal  
✅ Serverless-ready API deployed on **Vercel** (`GET /api/health`, auth, history & admin endpoints)  

## Quick Start

### 1. Clone & run locally
```bash
git clone https://github.com/kaustubhbendre/runtime3d.git
cd runtime3d
npm start
```

Open **http://localhost:3000** in your browser.

### 2. Scan any local project via CLI
```bash
node cli.js /path/to/your/project
```

### 3. Standalone mode
You can also open `public/index.html` directly in any browser — all 3D visuals and local recovery snapshots run offline using browser storage.

## Built-in Architecture Profiles

| Profile | Description |
|---|---|
| **Full-Stack SPA + Managed DB** | React 18, Edge CDN, Data Abstraction Layer, EmailJS, Supabase Auth & PostgreSQL RLS |
| **E-Commerce Microservices Cloud** | Cloudflare WAF, Fastify Order Service, Kong API Gateway, Prisma, Redis, Stripe & Auth0 |
| **Autonomous AI Agent Platform** | FastAPI Gateway, LangChain Orchestrator, Redis Queue, Celery Workers & Pinecone Vector DB |
| **Custom Uploaded Project** | Drop your project folder or `package.json` to auto-generate a live 3D architecture |

## Project Structure

```text
runtime3d/
├── public/                 # Interactive 3D/2D visualizer UI, SEO files & favicon
├── api/index.js            # Vercel serverless API entrypoint
├── data/db.json            # Seeded demo users, snapshots & audit logs
├── assets/                 # Preview banner for README
├── server.js               # Hardened Node.js HTTP & REST API server
├── cli.js                  # Command-line project analyzer
├── vercel.json             # Production Vercel rewrite & security header config
└── .github/workflows/      # Optional GitHub Pages static preview workflow
```

## Security Highlights

- **Passwords:** Salted PBKDF2-SHA512 (100,000 iterations) verified with `crypto.timingSafeEqual`.
- **Sessions:** Stateless HMAC-SHA256 expiring tokens with strict Role-Based Access Control (RBAC).
- **API Hardening:** Request size limits, sliding-window rate limiting, XSS sanitization, and path-traversal guards.
- **Security Headers:** Strict CSP, HSTS Preload, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.

## Author

**Kaustubh Bendre** — B.Sc. IT (3rd Year, 6th Semester), University of Mumbai  
[GitHub](https://github.com/kaustubhbendre) · [LinkedIn](https://www.linkedin.com/in/kaustubh-bendre-47b0502a9/) · [Portfolio](https://kaustubhbendre.github.io/devdeck-portfolio/)

## License

This project is licensed under the [MIT License](LICENSE).
