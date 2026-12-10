import { useId } from "react";

/** The assistant's face (the picture the user chose): the eye and the nose read "AI". */
export function AssistantFace({ size = 44, className }: { size?: number; className?: string }) {
  const hair = useId(); // it is on the page more than once, and each needs its own colours
  return (
    <svg aria-hidden width={size} height={size} viewBox="92 85 500 500" fill="none" className={className}>
      <defs>
        <linearGradient id={hair} x1="0" y1="102" x2="0" y2="567" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#cb8af6" />
          <stop offset=".56" stopColor="#8598f5" />
          <stop offset="1" stopColor="#92d3fb" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${hair})`}
        d="M310 102C190 102 104 190 104 312C104 420 164 497 260 525C266 512 268 499 267 483L362 537C398 556 436 567 468 567C534 567 579 515 579 424C579 262 470 102 310 102Z"
      />
      <path fill="#fff" d="M410 236C442 243 466 266 487 298C524 372 520 494 370 499L362 540L262 527C267 512 268 499 267 483L295 488C262 480 234 468 207 452C150 428 150 348 215 357C330 366 436 322 410 236Z" />
      <g stroke="#000" strokeLinecap="round" strokeLinejoin="round">
        <path strokeWidth="16" d="M210 357C184 350 164 366 164 396C164 422 180 440 206 448M487 298C530 388 502 499 370 499C350 499 332 497 315 493M354 500V533" />
        <path strokeWidth="25.5" d="M327 383C344 364 356 347 368 347C379 347 378 362 377 393M441 356L434 398" />
      </g>
    </svg>
  );
}
