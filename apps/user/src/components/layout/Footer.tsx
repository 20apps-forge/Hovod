import { Link } from 'react-router-dom';

export interface FooterLink {
  label: string;
  href: string;
}

export interface FooterProps {
  links?: FooterLink[];
}

export function Footer({ links = [] }: FooterProps) {
  return (
    <footer className="border-t border-[var(--sd-border)] bg-[var(--sd-surface)]">
      <div className="max-w-[1680px] mx-auto px-4 h-11 flex items-center justify-between gap-3 text-xs text-[var(--sd-text-subtle)]">
        <span>StreamDock</span>
        {links.length > 0 && (
          <div className="flex items-center gap-4 overflow-x-auto no-scrollbar">
            {links.map((link) => (
              <Link
                key={link.href + link.label}
                to={link.href}
                className="hover:text-[var(--sd-text)] transition-colors whitespace-nowrap"
              >
                {link.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </footer>
  );
}
