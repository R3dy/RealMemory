import type { ReactNode } from 'react';

/** One part of an open page: a heading, a line about it, and the content. `plate` puts the content on a panel. */
export default function Section({ title, count, note, action, id, children, className, plate }: { title: ReactNode; count?: ReactNode; note?: ReactNode; action?: ReactNode; id?: string; children: ReactNode; className?: string; plate?: boolean }) {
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
      {plate ? <div className="plate pg-plate">{children}</div> : children}
    </section>
  );
}
