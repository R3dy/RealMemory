import type { ReactNode } from 'react';

/** One part of an open page: a heading, a line about it, and the content. */
export default function Section({ title, count, note, action, id, children, className }: { title: ReactNode; count?: ReactNode; note?: ReactNode; action?: ReactNode; id?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`pg-sec${className ? ` ${className}` : ''}`} id={id}>
      <div className="pg-top">
        <div>
          <h2>
            {title}
            {count !== undefined && <em>{count}</em>}
          </h2>
          {note && <p>{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
