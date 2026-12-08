import React, { useCallback, useEffect, useState } from 'react';
import { AudioProvider } from './context/AudioContext';
import { StoreProvider } from './context/StoreContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { CheckoutModal } from './components/CheckoutModal';
import { HomePage } from './pages/HomePage';
import { DjDropsPage } from './pages/DjDropsPage';
import { MusicLibraryPage } from './pages/MusicLibraryPage';
import { DjSoftwarePage } from './pages/DjSoftwarePage';
import { SupportPage } from './pages/SupportPage';
import { AdminPage } from './pages/AdminPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { loadPendingOrder } from './lib/pendingOrder';
import { trackPageView } from './lib/analytics';
import type { MegaBundlePublic, Product, SectionSlug } from './types/store';

const GATEWAY_RETURN_WINDOW_MS = 30 * 60 * 1000;

function resolveRouteFromLocation(): SectionSlug {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);

  if (path === '/dj-drops' || hash === '#dj-drops') return 'dj-drops';
  if (path === '/music-library' || hash === '#music-library') return 'music-library';
  if (path === '/dj-software' || path === '/softwares' || hash === '#softwares') return 'dj-software';
  if (path === '/checkout') return 'checkout';
  if (path === '/order-status') return 'order-status';
  if (path === '/support' || hash === '#contact') return 'support';
  if (path === '/admin' || path === '/admin.html') return 'admin';

  if (path === '/') {
    if (
      params.has('ref') ||
      params.has('order_reference') ||
      params.has('transaction_id') ||
      params.has('tx_ref') ||
      params.has('reference')
    ) {
      return 'order-status';
    }
    const pending = loadPendingOrder();
    if (
      pending?.opened_gateway_at &&
      !pending.auto_downloaded_at &&
      Date.now() - pending.opened_gateway_at <= GATEWAY_RETURN_WINDOW_MS
    ) {
      return 'order-status';
    }
  }

  return 'home';
}

const ROUTE_TITLES: Record<SectionSlug, string> = {
  home: 'One Music Store by One Spencer — DJ Drops, Music Packs & Software',
  'dj-drops': 'DJ Drops & Voiceovers — One Music Store by One Spencer',
  'music-library': 'Music Library — One Music Store by One Spencer',
  'dj-software': 'DJ Software — One Music Store by One Spencer',
  checkout: 'Secure Checkout — One Music Store by One Spencer',
  support: 'Support & Order Lookup — One Music Store by One Spencer',
  'order-status': 'Order Confirmation & Downloads — One Music Store by One Spencer',
  admin: 'Admin Dashboard — One Music Store',
};

const ROUTE_PATHS: Record<SectionSlug, string> = {
  home: '/',
  'dj-drops': '/dj-drops',
  'music-library': '/music-library',
  'dj-software': '/dj-software',
  checkout: '/checkout',
  support: '/support',
  'order-status': '/order-status',
  admin: '/admin',
};

function StoreShell() {
  const [route, setRoute] = useState<SectionSlug>(resolveRouteFromLocation);
  const [checkoutProduct, setCheckoutProduct] = useState<Product | null>(null);
  const [checkoutBundle, setCheckoutBundle] = useState<MegaBundlePublic | null>(null);

  const navigate = useCallback((nextRoute: SectionSlug, query?: string) => {
    setRoute(nextRoute);
    const basePath = ROUTE_PATHS[nextRoute] || '/';
    const targetUrl = query ? `${basePath}?${query}` : basePath;
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOrderProduct = useCallback(
    (product: Product) => {
      setCheckoutBundle(null);
      setCheckoutProduct(product);
      navigate('checkout', `pack=${encodeURIComponent(product.id)}`);
    },
    [navigate],
  );

  const handleOrderBundle = useCallback(
    (bundle: MegaBundlePublic) => {
      setCheckoutProduct(null);
      setCheckoutBundle(bundle);
      navigate('checkout', `bundle=${encodeURIComponent(bundle.id)}`);
    },
    [navigate],
  );

  useEffect(() => {
    document.title = ROUTE_TITLES[route];
    let robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = route === 'admin' ? 'noindex, nofollow' : 'index, follow';
    if (route !== 'admin') {
      const path = `${ROUTE_PATHS[route] || '/'}${window.location.search || ''}`;
      trackPageView(path);
    }
  }, [route]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRouteFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#09090B] text-zinc-100">
      <Navbar
        currentRoute={
          route === 'order-status' ? 'support' : route === 'checkout' ? 'music-library' : route
        }
        onNavigate={navigate}
      />

      <main className="flex-1 pb-12">
        {route === 'home' && (
          <HomePage
            onNavigate={navigate}
            onOrder={handleOrderProduct}
            onOrderBundle={handleOrderBundle}
          />
        )}
        {route === 'dj-drops' && (
          <DjDropsPage onNavigate={navigate} onOrder={handleOrderProduct} />
        )}
        {route === 'music-library' && (
          <MusicLibraryPage
            onNavigate={navigate}
            onOrder={handleOrderProduct}
            onOrderBundle={handleOrderBundle}
          />
        )}
        {route === 'dj-software' && (
          <DjSoftwarePage onNavigate={navigate} onOrder={handleOrderProduct} />
        )}
        {route === 'checkout' && (
          <CheckoutPage
            initialProduct={checkoutProduct}
            initialBundle={checkoutBundle}
            onNavigate={navigate}
          />
        )}
        {(route === 'support' || route === 'order-status') && <SupportPage />}
        {route === 'admin' && <AdminPage onBackToStore={() => navigate('home')} />}
      </main>

      <Footer onNavigate={navigate} />
      <AudioPlayerBar />
      <CheckoutModal
        product={null}
        onClose={() => setCheckoutProduct(null)}
        onViewOrder={(orderRef) => {
          setCheckoutProduct(null);
          navigate('order-status', `ref=${encodeURIComponent(orderRef)}`);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <AudioProvider>
        <StoreShell />
      </AudioProvider>
    </StoreProvider>
  );
}
