// Generated from public/logo/mark.svg by scripts/generate-brand-icons.mjs.
import { cn } from "@/components/lib/utils.js";

export function ZCodeAboutLogo({
  className,
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="120"
      height="120"
      viewBox="0 0 120 120"
      fill="currentColor"
      className={cn("shrink-0 text-current", className)}
      aria-hidden="true"
      focusable="false"
    >
      {animated ? (
        <animate
          attributeName="opacity"
          begin="3s"
          dur="1.8s"
          repeatCount="indefinite"
          values="1;0.4;1"
        />
      ) : null}
      <g transform="translate(60 60) scale(0.78) translate(-60 -60)">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M116 9H63L61 11L59 15V17H101L102 18L100 22L98 24L96 29L94 31L92 36L87 43L85 48L83 50L81 55L76 62L75 65H104L105 66V76L104 77H56L55 76L57 72L59 70L61 65L63 63L64 60L66 58L68 53L70 51L72 46L77 39L79 34L81 32L82 28H52L50 30L48 35L46 37L45 40L42 44L40 43L35 33L31 28H1L4 35L6 37L8 42L10 44L11 47L13 49L15 54L17 56L19 61L21 63L22 66L24 68L26 72L22 80L17 87L15 92L13 94L11 99L9 101L8 104H51L56 97L55 96H23L22 95L35 72L33 68L31 66L30 63L28 61L26 56L24 54L22 49L20 47L18 42L16 40L15 38L16 36H27L30 40L31 43L33 45L35 50L37 52L39 57L42 61L44 56L46 54L48 49L50 47L52 42L54 40L56 36H68L69 37L67 39L65 44L63 46L61 51L59 53L57 58L52 65L50 70L48 72L46 77L44 79L41 85H113V58H90L89 56Z"
        />
      </g>
    </svg>
  );
}

/** Legacy name retained for callers; uses the same YZCode brand mark. */
export function ZCodeWordmarkLogo({ className }: { className?: string }) {
  return <ZCodeAboutLogo className={className} />;
}
