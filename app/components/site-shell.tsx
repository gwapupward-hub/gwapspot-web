import Link from "next/link";
import type { ReactNode } from "react";
import type { EcosystemProduct } from "../lib/ecosystem";
import { getProductDestination, socialLinks } from "../lib/ecosystem";

export function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
      <path
        d="M4 10h11M11 5l5 5-5 5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SparkIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 2l1.7 6.3L20 10l-6.3 1.7L12 18l-1.7-6.3L4 10l6.3-1.7L12 2Z"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <Link className="brand" href="/" aria-label="GWAP home" data-native-nav>
        <span className="brand-mark">
          <img
            src="/logos/gwap-agent-clear.svg"
            alt=""
            width={40}
            height={40}
            decoding="async"
          />
        </span>
        <span className="brand-copy">
          <strong>GWAP</strong>
          <small>Grind With A Purpose</small>
        </span>
      </Link>

      <nav className="desktop-nav" aria-label="Primary navigation">
        <Link href="/launch">Launch</Link>
        <Link href="/ecosystem">Ecosystem</Link>
        <Link href="/developers">Developers</Link>
        <Link href="/docs">Docs</Link>
        <Link href="/about">About</Link>
        <Link href="/roadmap">Roadmap</Link>
        <Link href="/community">Community</Link>
        <Link href="/contact">Contact</Link>
      </nav>

      <nav className="mobile-quick-nav" aria-label="Mobile navigation">
        <Link href="/" data-native-nav>Home</Link>
        <Link href="/ecosystem" data-native-nav>Ecosystem</Link>
        <Link href="/docs" data-native-nav>Docs</Link>
        <Link href="/app" data-native-nav>GWAP OS</Link>
        <Link href="/launch" data-native-nav>Launch</Link>
        <Link href="/developers" data-native-nav>Developers</Link>
        <Link href="/about" data-native-nav>About</Link>
        <Link href="/roadmap" data-native-nav>Roadmap</Link>
        <Link href="/community" data-native-nav>Community</Link>
        <Link href="/contact" data-native-nav>Contact</Link>
      </nav>

      <Link className="header-cta" href="/app">
        GWAP OS <ArrowIcon />
      </Link>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer expanded-footer">
      <Link className="footer-brand" href="/" aria-label="GWAP home" data-native-nav>
        <img
          src="/logos/gwap-agent-clear.svg"
          alt=""
          width={34}
          height={34}
          loading="lazy"
          decoding="async"
        />
        <div>
          <strong>GWAP</strong>
          <span>Grind With A Purpose</span>
        </div>
      </Link>

      <p>Building connected digital infrastructure with purpose.</p>

      <div className="footer-links">
        <Link href="/app">GWAP OS</Link>
        <Link href="/public-proof">Public Proof</Link>
        <Link href="/docs">Docs</Link>
        <Link href="/launch">Launchpad</Link>
        <Link href="/ecosystem">Ecosystem</Link>
        <Link href="/developers">Developers</Link>
        <Link href="/about">About</Link>
        <Link href="/roadmap">Roadmap</Link>
        <Link href="/changelog">Build Log</Link>
        <Link href="/support">Support</Link>
        <Link href="/contact">Contact</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </div>

      <small>© {new Date().getFullYear()} GWAP. All rights reserved.</small>
    </footer>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <main className="inner-main">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <SiteHeader />
      {children}
      <SiteFooter />
    </main>
  );
}

type PageHeroProps = {
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
};

export function PageHero({ eyebrow, title, description, children }: PageHeroProps) {
  return (
    <section className="inner-hero">
      <span className="eyebrow">
        <SparkIcon /> {eyebrow}
      </span>
      <h1>{title}</h1>
      <p>{description}</p>
      {children ? <div className="inner-hero-actions">{children}</div> : null}
    </section>
  );
}

type ProductCardProps = {
  product: EcosystemProduct;
  index: number;
  headingLevel?: "h3" | "h4";
};

export function ProductCard({
  product,
  index,
  headingLevel = "h3",
}: ProductCardProps) {
  const ProductHeading = headingLevel;

  return (
    <Link
      className={`product-card product-card--${product.slug} accent-${product.accent}`}
      href={getProductDestination(product)}
      data-native-product-link
      prefetch={false}
    >
      <div className="product-card-top">
        <span className="product-number">{String(index + 1).padStart(2, "0")}</span>
        <span
          className={`status status-${product.status.toLowerCase().replaceAll(" ", "-")}`}
        >
          {product.status}
        </span>
      </div>
      <div className="product-logo-wrap">
        <img
          src={product.logo}
          alt={`${product.name} logo`}
          width={128}
          height={128}
          loading="lazy"
          decoding="async"
        />
      </div>
      <div>
        <span className="product-eyebrow">{product.eyebrow}</span>
        <ProductHeading>{product.name}</ProductHeading>
        <p>{product.summary}</p>
      </div>
      <span className="product-link">
        View product <ArrowIcon />
      </span>
    </Link>
  );
}

export function SocialGrid() {
  return (
    <div className="social-grid">
      {socialLinks.map((social) => (
        <a href={social.href} target="_blank" rel="noreferrer" key={social.label}>
          <span>
            <strong>{social.label}</strong>
            <small>{social.description}</small>
          </span>
          <ArrowIcon />
        </a>
      ))}
    </div>
  );
}
