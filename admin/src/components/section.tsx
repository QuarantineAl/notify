import { type ReactNode, type Ref, useId } from 'react';

interface SectionProps {
  title: string;
  // At the end of the title's line.
  aside?: ReactNode;
  // For moving the focus to the title.
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}

export function Section({ title, aside, titleRef, children }: SectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="head">
        <h2 id={id} ref={titleRef} tabIndex={-1}>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
