import { Link } from 'react-router-dom';

export interface FooterLink {
  label: string;
  href: string;
  onClick?: () => void;
}

export interface FooterProps {
  links?: FooterLink[];
}

export function Footer({ links = [] }: FooterProps) {
  return (
    <footer className="border-t border-[var(--sd-border)] bg-[var(--sd-bg)] mt-4">
      <div className="mx-auto max-w-[1800px] px-3 sm:px-4 h-12 flex items-center justify-between gap-3 text-[11px] text-[var(--sd-text-subtle)]">
        <p className="shrink-0">© 2025 StreamDock</p>
        {links.length > 0 && (
          <div className="flex items-center gap-3 sm:gap-4 overflow-x-auto no-scrollbar">
            {links.map((link) => (
              <Link
                key={link.href + link.label}
                to={link.href}
                onClick={link.onClick}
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
