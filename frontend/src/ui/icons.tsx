/**
 * Local inline SVG icons (no external fonts/CDN/favicon fetches).
 */
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function baseProps({ size = 16, ...props }: IconProps): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.4,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    focusable: false,
    ...props,
  };
}

export function FolderIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2 3.5h4l1.3 1.5H14v7.5H2z" />
    </svg>
  );
}

export function BookmarkIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4 2.5h8v11L8 11l-4 2.5z" />
    </svg>
  );
}

export function SeparatorIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2.5 8h11" strokeWidth={1.8} />
    </svg>
  );
}

export function OpaqueIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M6.5 6.2a1.6 1.6 0 1 1 2.7 1.2c-.7.4-1.2.8-1.2 1.7" />
      <circle cx="8" cy="11.7" r="0.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3.5 6 8 10.5 12.5 6" />
    </svg>
  );
}

export function OpenIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M2 4h4l1.4 1.5H14v3H2z" />
      <path d="M2 7.5h12l-1.4 5H3.4z" />
    </svg>
  );
}

export function SaveIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3 2.5h8l2 2v9H3z" />
      <path d="M5.5 2.5v3.5h5V2.5M5 13.5V9h6v4.5" />
    </svg>
  );
}

export function SaveAsIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3 2.5h7l2 2v4.2H3z" />
      <path d="M5.5 2.5v3h4.5v-3M5 16v-4.2h5.5V16" transform="translate(0 -2.5)" />
      <path d="M11 11.5v4M9 13.5h4" />
    </svg>
  );
}

export function AboutIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 7v4" />
      <circle cx="8" cy="5" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PanelCollapseIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="2" y="3" width="12" height="10" rx="1" />
      <path d="M10.5 3v10M8.2 6 6 8l2.2 2" />
    </svg>
  );
}

export function PanelExpandIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="2" y="3" width="12" height="10" rx="1" />
      <path d="M10.5 3v10M6 6l2.2 2L6 10" />
    </svg>
  );
}
