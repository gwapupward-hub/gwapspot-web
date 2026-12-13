import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./os-hub.module.css";

/**
 * Shared Operation CLARITY hub primitives. Each hub answers:
 * where am I (header), what should I do next (one primary card) and
 * what else can I do here (rows, with advanced items behind disclosure).
 */
export function HubPage({ children }: { children: ReactNode }) {
  return <div className={styles.page}>{children}</div>;
}

export function HubHeader({ kicker, title, lead, id }: { kicker: string; title: string; lead?: ReactNode; id?: string }) {
  return (
    <header className={styles.header}>
      <p className={styles.kicker}>{kicker}</p>
      <h1 id={id}>{title}</h1>
      {lead ? <p className={styles.lead}>{lead}</p> : null}
    </header>
  );
}

export function HubPrimary({ title, detail, children, labelledBy }: { title: string; detail?: ReactNode; children?: ReactNode; labelledBy?: string }) {
  return (
    <section className={styles.primary} aria-labelledby={labelledBy}>
      <h2 id={labelledBy}>{title}</h2>
      {detail ? <p>{detail}</p> : null}
      {children ? <div className={styles.primaryActions}>{children}</div> : null}
    </section>
  );
}

export function HubPrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link className={styles.primaryAction} href={href}>{children}</Link>;
}

export function HubSecondaryLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link className={styles.secondaryAction} href={href}>{children}</Link>;
}

export type HubRowItem = {
  href: string;
  icon: string;
  title: string;
  detail: string;
  state?: string;
  muted?: boolean;
};

export function HubSection({ label, items, twoColumn = false, children }: { label: string; items?: HubRowItem[]; twoColumn?: boolean; children?: ReactNode }) {
  return (
    <section className={styles.section} aria-label={label}>
      <h2 className={styles.sectionLabel}>{label}</h2>
      {items?.length ? (
        <ul className={`${styles.list} ${twoColumn ? styles.two : ""}`}>
          {items.map((item) => (
            <li key={item.href + item.title}>
              <Link className={`${styles.row} ${item.muted ? styles.muted : ""}`} href={item.href}>
                <span className={styles.icon} aria-hidden="true">{item.icon}</span>
                <span className={styles.body}>
                  <strong>{item.title}</strong>
                  <small>{item.detail}</small>
                </span>
                {item.state ? <span className={styles.state}>{item.state}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {children}
    </section>
  );
}

export function HubDisclosure({ summary, hint, children }: { summary: string; hint?: string; children: ReactNode }) {
  return (
    <details className={styles.disclosure}>
      <summary>
        {summary}
        {hint ? <small>{hint}</small> : null}
      </summary>
      <div className={styles.disclosureBody}>{children}</div>
    </details>
  );
}

export function HubNote({ children }: { children: ReactNode }) {
  return <p className={styles.note}>{children}</p>;
}

export const hubStyles = styles;
