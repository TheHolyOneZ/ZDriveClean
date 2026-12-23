import type { ButtonHTMLAttributes, ReactNode } from "react";

type Look = "primary" | "erase" | "secondary" | "quiet" | "ghost";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: Look;
  danger?: boolean;
  small?: boolean;
  icon?: ReactNode;
  keys?: string;
}

export function Button({ look = "secondary", danger, small, icon, keys, className = "", children, ...rest }: Props) {
  return (
    <button
      type="button"
      className={`btn btn-${look}${danger ? " is-danger" : ""}${small ? " is-small" : ""} ${className}`}
      {...rest}
    >
      {icon}
      {children}
      {keys && <Kbd>{keys}</Kbd>}
    </button>
  );
}

interface IconProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  keys?: string;
}

export function IconButton({ label, keys, className = "", children, ...rest }: IconProps) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} data-tip={label} data-keys={keys} {...rest}>
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd data">{children}</kbd>;
}
