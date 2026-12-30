import PageBackdrop from "@/components/landing/PageBackdrop";
import Navbar from "@/components/landing/Navbar";
import Footer from "@/components/landing/Footer";

/** Legal pages: the shared public chrome around a narrow reading column. */
export default function LegalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative isolate flex min-h-screen flex-col">
      <PageBackdrop />
      <Navbar />
      <div className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        {children}
      </div>
      <Footer />
    </div>
  );
}
