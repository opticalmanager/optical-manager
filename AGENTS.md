<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Optical Manager UI/UX & High-Density Design Guidelines

1. **High-Density Proportions & Compact Spacing**:
   - Always design enterprise SaaS dashboards with compact, proportional spacing (Stripe/Linear/Vercel standard) to fit key metrics and tables onto standard laptop screens without vertical scroll fatigue.
   - Use `p-3.5` to `p-4` padding for KPI cards, `py-2.5 px-4` for table rows, and keep section gaps compact (`gap-3.5` to `gap-4`).

2. **No Duplicate Action Buttons**:
   - Never duplicate primary call-to-action buttons (e.g. `+ New Invoice`, `+ Add Patient`) across both the sticky Topbar header and inner page headers. The sticky Topbar is the single primary source for top-level quick actions.

3. **Interactive KPI Selection States**:
   - Top metric/KPI cards must feature crisp hover states and active selection borders (`border-2 border-[#2563eb] shadow-md scale-[1.01]`).
   - Selecting a card must instantly filter/update the main table below with zero latency.

4. **Typography & Badge Hierarchy**:
   - Keep page titles crisp (`text-xl font-bold tracking-tight text-slate-900`) and metric values proportional (`text-2xl font-extrabold`).
   - Use soft HSL pill badges (`bg-blue-50 text-[#2563eb]`, `bg-emerald-50 text-emerald-600`, `bg-rose-50 text-rose-600`) with small sharp fonts (`text-[10px]` / `text-xs font-bold`).

5. **Universal Multi-Device Responsiveness**:
   - Every UI component developed must be 100% responsive across mobile, tablet, laptop, and desktop displays, adhering to modern UI/UX design standards.

6. **Production-Ready & Detailed Implementation Plans**:
   - Every implementation plan must be highly detailed, clear for agent execution, production-ready, and backed by robust, industry-grade logic.

7. **Zero-Latency & Optimized Codebase**:
   - Code must be highly optimized, efficient, free of unnecessary re-renders, and built for zero-latency user experiences.

8. **Industry-Grade Database Management**:
   - Database schemas, Drizzle migrations, indexing, and service queries must be managed to enterprise/production standards.

9. **Backwards Compatibility & Feature Integrity**:
   - Never break existing functionality, routes, or workflows when adding new features, unless explicitly instructed by the user.

10. **Synchronized Documentation Maintenance (`docs/`)**:
    - Whenever performing any development, adding features, modifying database schemas, updating architecture, adding API endpoints, or configuring external services, you MUST simultaneously update the relevant documentation files inside the `docs/` directory (`docs/overview.md`, `docs/architecture.md`, `docs/tech_stack.md`, `docs/user_flow.md`, `docs/database_schema.md`, `docs/ai_spec.md`, `docs/requirements.md`, `docs/services_used.md`, `docs/api_routes.md`). System documentation must always remain 100% synchronized with the live codebase.

11. **Minimal Compilation & Optimized Rendering Performance**:
    - Always write lightweight, modular code logic optimized for minimal compilation time and ultra-fast client/server rendering, eliminating heavy unused imports, redundant re-renders, and unnecessary runtime overhead.

12. **Automatic Cleanup of Obsolete & Unused Files/Code**:
    - Always immediately delete unused files, deprecated route handlers, dead components, or temporary runner scripts after creating replacement features or updating existing code. Never leave redundant, unused, or orphaned files in the codebase.

13. **Strict Input Field Typing & Datatype Enforcement**:
    - When creating or updating any input field, always ensure that only valid datatypes and strict input constraints are permitted (e.g. numeric-only restrictions for mobile numbers with 10-digit regional formatting and `onKeyPress`/`inputMode` restrictions, proper date controls for dates, structured email formatters). Never permit arbitrary string entry in fields requiring specific data formats.

14. **Strict Real Data & Zero Mock Data Policy**:
    - Never use hardcoded mock/fake data, placeholder dummy arrays, or simulated stub responses in components, services, or actions. All code deployed to the codebase must strictly integrate with authentic production database queries, live schema models, multi-tenant organization contexts, and real API/server actions to ensure immediate production readiness without risk of shipping dummy data.

15. **Zero-Positional Selectors & Strict Print Chrome Isolation**:
    - Never use positional DOM selectors (e.g. `> div:first-child`, `> div:nth-child(n)`, `> * > *`) in CSS or `<style>` blocks to target or hide external layout elements like sidebars, headers, or navbars.
    - All shell layout components (`Sidebar`, `Topbar`, `ShopLayoutClient`, modals) must declare their own print visibility explicitly using `print:hidden` or semantic data attributes (`[data-sidebar]`, `[data-topbar]`).
    - Inner document components (`InvoiceDocument`, `ReceiptDocument`, `SharedInvoiceViewer`) must strictly format their own bounding box and never attempt to manipulate parent flex or grid containers through un-scoped global rules.

16. **Strict Ephemeral Script Cleanup & Commit Hygiene**:
    - One-off data migration, backfill, incremental sync, diagnostic, audit, or single-task runner scripts must be stored outside the repo (in the session scratch directory) or **deleted immediately** once execution and database verification succeed.
    - Never leave completed task-only scripts under `scripts/` or anywhere else in the repository; ensure only permanent, runtime/build/test-essential codebase files and synchronized docs remain in the working tree for commit.
