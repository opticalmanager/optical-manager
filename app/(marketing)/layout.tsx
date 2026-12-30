import Navbar from "@/components/landing/Navbar";
import Footer from "@/components/landing/Footer";

/**
 * Shared chrome for the indexable marketing pages (`/how-it-works`,
 * `/pricing`, `/faq`, `/about`). Same navbar and footer as the landing page;
 * both are free of framer-motion.
 */
export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900 selection:bg-blue-100">
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}
