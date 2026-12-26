export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
        <rect x="1" y="1" width="46" height="46" rx="15" fill="#ff613b" />
        <path d="M10 36 18 13h7l-3 9h6l3-9h7l-8 23h-7l3-9h-6l-3 9z" fill="#fff" />
      </svg>
      <div>
        HELSINKI<small>UNLOCKED</small>
      </div>
    </div>
  )
}

export function Skyline({ city }: { city: string }) {
  return (
    <svg viewBox="0 0 68 46" width="64" height="44" aria-hidden="true" className="sky">
      <rect width="68" height="46" rx="10" fill="currentColor" opacity=".17" />
      <circle cx="49" cy="14" r="8" fill="currentColor" opacity=".68" />
      <g fill="currentColor" opacity=".35">
        <path d="M0 37Q8 14 26 29T68 25V38H0Z" />
      </g>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {city === '091' ? (
          <>
            <path d="M10 37V24h8v13m-8-13q4-12 8 0m26 13V24h8v13m-8-13q4-12 8 0M23 23v-6h15v6M23 17q1-10 7.5-10T38 17M31 7V3m-2 2h4M18 26l13-6 13 6H18Z" />
            <path d="M21 29v7m5-7v7m5-7v7m5-7v7m5-7v7M7 38h50" />
          </>
        ) : city === '049' ? (
          <>
            <path d="M7 37h54M20 37V19l12-5v23m0-16 12-3v19M12 37V26l8-3m4 0v9m4-11v11m8-8v8m4-9v9m11 5v-6h-5l7-14 7 14h-5v6M13 21l3-9 4 5" />
          </>
        ) : city === '092' ? (
          <>
            <path d="M6 38h55M14 37a16 16 0 0 1 32 0m-32-1 16-14 16 14m-25 0 9-14 9 14m-23-6h28m4 7V26h8v11M29 12l9-2 8-6 2 1-4 5 9 2 3-2h2l-3 5-10-1-8 5-2-1 4-5z" />
          </>
        ) : (
          <>
            <path d="M7 37h54M11 37v-8H6l8-16 7 14M50 37v-7h-5l8-19 9 19h-6v7M20 37V26l13-10 12 10v11M18 27l15-12 14 12M29 37V27h7v10M38 20v-6h4v9" />
          </>
        )}
      </g>
    </svg>
  )
}
