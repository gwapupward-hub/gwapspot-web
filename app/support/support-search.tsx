"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { replyTo, suggestedIds, supportAnswers, type SupportReply } from "../lib/support-answers";
import styles from "./support.module.css";

const suggestions = suggestedIds.flatMap((id) => supportAnswers.filter((a) => a.id === id));

export function SupportSearch() {
  const [input, setInput] = useState("");
  const [reply, setReply] = useState<SupportReply | null>(null);

  function ask(question: string) {
    if (!question.trim()) return;
    const next = replyTo(question);
    setReply(next);
    // Don't leave a pasted secret on screen.
    setInput(next.kind === "secret" ? "" : question);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    ask(input);
  }

  return (
    <div className={styles.search}>
      <form className={styles.form} onSubmit={onSubmit} role="search">
        <label htmlFor="support-question" className={styles.label}>
          Your question
        </label>
        <div className={styles.row}>
          <input
            id="support-question"
            className={styles.input}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="What is GNS?"
            maxLength={2000}
            autoComplete="off"
          />
          <button type="submit" className="primary-button">
            Ask
          </button>
        </div>
      </form>

      <div className={styles.chips}>
        {suggestions.map((s) => (
          <button type="button" key={s.id} className={styles.chip} onClick={() => ask(s.question)}>
            {s.question}
          </button>
        ))}
      </div>

      <div aria-live="polite">
        {reply ? (
          <div className={styles.answer}>
            {reply.kind === "answer" ? (
              <>
                <h2>{reply.entry.question}</h2>
                <p>{reply.entry.answer}</p>
                {reply.entry.source ? (
                  <p>
                    Source: <Link href={reply.entry.source.href}>{reply.entry.source.label}</Link>
                  </p>
                ) : null}
              </>
            ) : (
              <p>{reply.text}</p>
            )}
            <a href="https://t.me/GwapSpot_SupportBot" target="_blank" rel="noreferrer">
              Still stuck? Open the Telegram support bot
            </a>
          </div>
        ) : null}
      </div>
    </div>
  );
}
