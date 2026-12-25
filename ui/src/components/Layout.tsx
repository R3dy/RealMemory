import { Outlet } from 'react-router';
import Navbar from './Navbar';
import NavRail from './NavRail';
import Footer from './Footer';

/**
 * App shell, laid out like the RealHax Lab Workspace console: the rail runs
 * the full height on the left (a bottom bar on phones), the header sits over
 * the content, and a thin status line closes the bottom. The document itself
 * scrolls (charts reveal on scroll), so the rail and header are sticky.
 */
export default function Layout() {
  return (
    <div className="flex min-h-[100dvh] flex-col-reverse bg-void text-mid md:flex-row">
      <div className="sticky bottom-0 z-40 md:top-0 md:h-[100dvh]">
        <NavRail />
      </div>
      <div className="flex min-h-[100dvh] min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-50">
          <Navbar />
        </div>
        <main className="relative min-w-0 flex-1">
          <Outlet />
        </main>
        <Footer />
      </div>
    </div>
  );
}
