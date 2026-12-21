import { BRAND } from '@/lib/model';

// Fachada original, desenhada em três planos. O painel compacto reutiliza a mesma ilustração.
export default function Pharmacy() {
  return (
    <svg viewBox="0 0 680 520" aria-hidden="true" className="pharmacy" fill="none">
      <defs>
        <linearGradient id="front" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset="1" stopColor="#cde6ea" />
        </linearGradient>
        <linearGradient id="side" x1="0" y1="0" x2=".6" y2="1">
          <stop stopColor="#679eae" />
          <stop offset="1" stopColor="#9accaF" />
        </linearGradient>
        <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#195066" />
          <stop offset="1" stopColor="#62a2aa" />
        </linearGradient>
        <linearGradient id="stripe" x1="0" y1="0" x2="1" y2=".2">
          <stop stopColor="#10a989" />
          <stop offset="1" stopColor="#087d75" />
        </linearGradient>
        <linearGradient id="paving" x1="0" y1="0" x2=".6" y2="1">
          <stop stopColor="#bee3db" />
          <stop offset="1" stopColor="#f2fffa" />
        </linearGradient>
        <radialGradient id="tree" cx=".27" cy=".16" r=".83">
          <stop stopColor="#adf298" />
          <stop offset=".53" stopColor="#46c58d" />
          <stop offset="1" stopColor="#07816d" />
        </radialGradient>
        <radialGradient id="floorShadow">
          <stop stopColor="#002e3e" stopOpacity=".7" />
          <stop offset="1" stopColor="#002e3e" stopOpacity="0" />
        </radialGradient>
        <g id="planter">
          <ellipse rx="38" ry="10" cx="8" cy="1" fill="#28706e" opacity=".2" />
          <path fill="#fff" d="M-20-26H20L16 0Q0 9-16 0Z" />
          <path fill="#b4d9dd" d="M20-26L16 0Q10 4 0 4L2-21Z" />
          <ellipse cy="-26" rx="20" ry="6" fill="#447576" stroke="#def5f0" strokeWidth="3" />
          <path d="M0-26V-69" stroke="#88573d" strokeWidth="6" strokeLinecap="round" />
          <path fill="url(#tree)" d="M0-131C-21-131-36-85-34-71C-34-38 34-37 34-72C35-94 18-131 0-131" />
        </g>
        <g id="shelf">
          <rect width="85" height="84" fill="#498c96" />
          {[0, 1, 2].map((row) => (
            <g key={row} transform={`translate(0 ${row * 26})`}>
              {Array.from({ length: 8 }, (_, i) => {
                const h = [19, 18, 12, 14, 19, 11, 16, 16][(i + row * 2) % 8];
                const color = ['#ffc377', '#bcecf2', '#25ccad', '#fc907e', '#b1ddf4'][(i + row * 3) % 5];
                return (
                  <g key={i} transform={`translate(${4 + 10 * i} ${22 - h})`}>
                    <rect width="8" height={h} rx="1" fill={i % 3 ? '#ecfffa' : color} />
                    <rect y="3" width="8" height="4" fill={color} />
                  </g>
                );
              })}
              <rect y="22" width="85" height="4" fill="#d2f6ee" />
            </g>
          ))}
        </g>
        <g id="plus">
          <path fill="currentColor" d="M-7-22H7V-7H22V7H7V22H-7V7H-22V-7H-7Z" />
        </g>
        <g id="window">
          <rect width="98" height="125" rx="2" fill="#104256" />
          <rect x="4" y="4" width="90" height="117" fill="url(#glass)" />
          <use href="#shelf" x="7" y="35" />
          <path d="M4 4H70L29 121H4ZM83 4H94V17L58 121H42Z" fill="#e8fcff" opacity=".24" />
          <path d="M49 0V125M0 25H98" stroke="#27576b" strokeWidth="4" />
          <rect y="120" width="98" height="8" fill="#b6dbde" />
        </g>
        <g id="bush">
          <ellipse cx="0" cy="-1" rx="28" ry="9" fill="#215454" opacity=".3" />
          <circle cx="0" cy="-18" r="22" fill="url(#tree)" />
          <circle cx="-17" cy="-12" r="14" fill="url(#tree)" />
          <circle cx="16" cy="-12" r="15" fill="url(#tree)" />
        </g>
      </defs>
      <ellipse cx="346" cy="398" rx="334" ry="121" fill="url(#floorShadow)" />
      <path d="M36 357L448 465L646 351V371L448 486L36 378Z" fill="#76aeaf" />
      <path d="M36 357L448 465V486L36 378Z" fill="#b7d8dc" />
      <path d="M36 357L232 247L646 351L448 465Z" fill="url(#paving)" />
      <path d="M52 348L451 453L632 348M104 375L179 330M399 453L488 401" stroke="#a1c6cd" strokeWidth="1.2" />
      <path d="M106 354L446 441L624 343L269 260Z" fill="#73a8ae" opacity=".48" />
      <g transform="matrix(1 .255 0 1 107 125)">
        <rect width="338" height="228" fill="url(#front)" />
        <rect y="86" width="338" height="22" fill="#a5c5ca" />
        <rect y="217" width="338" height="11" fill="#70a6ac" />
        <use href="#window" x="13" y="94" />
        <use href="#window" x="227" y="94" />
        <rect x="123" y="91" width="92" height="139" rx="1" fill="#184858" />
        <rect x="127" y="98" width="84" height="126" fill="url(#glass)" />
        <path d="M127 98H186L146 224H127ZM204 98H211V124L176 224H163Z" fill="#c4eaf0" opacity=".32" />
        <path d="M126 119H214M169 95V225" stroke="#163e52" strokeWidth="4" />
        <path d="M128 167H210" stroke="#37dabe" strokeWidth="5" />
        <path d="M162 159V181M176 159V181" stroke="#f5fffe" strokeWidth="3" strokeLinecap="round" />
        <path d="M0 0H338V75H0Z" fill="url(#front)" />
        <rect y="65" width="338" height="20" fill="url(#stripe)" />
        <use href="#plus" x="46" y="34" color="#008874" />
        <text
          x="83"
          y="46"
          fill="#0e4752"
          fontWeight="900"
          fontFamily="Manrope Variable, sans-serif"
          fontSize="34"
          letterSpacing=".1"
        >
          {BRAND}
        </text>
      </g>
      <g transform="matrix(1 -.57 0 1 445 211.19)">
        <rect width="140" height="228" fill="url(#side)" />
        <rect y="65" width="140" height="20" fill="#08615d" />
        <rect y="217" width="140" height="11" fill="#588795" />
        <use href="#window" x="23" y="94" />
        <path d="M0 85H140V111L0 95Z" fill="#17435a" opacity=".2" />
        <rect x="18" y="94" width="110" height="125" fill="#0b4862" opacity=".25" />
      </g>
      <path d="M100 112L248 28L593 116L445 201Z" fill="#f4fffc" />
      <path d="M121 109L249 37L573 119L445 191Z" fill="#b1cfd4" />
      <path d="M132 112L249 47L560 126L445 191Z" fill="#deefed" />
      <path d="M100 112L445 201V213L100 125Z" fill="#dff7f5" />
      <path d="M445 201L593 116V129L445 213Z" fill="#91b6c3" />
      <g transform="translate(207 94)">
        <path d="M0 10L50-18L139 5L87 35Z" fill="#93b3ba" opacity=".58" />
        <path d="M0-14L39-36L113-17L74 5Z" fill="white" />
        <path d="M0-14L74 5V30L0 11Z" fill="#c7e4e7" />
        <path d="M74 5L113-17V8L74 30Z" fill="#789fac" />
        <path d="M9-4L65 10M9 2L65 16M9 8L65 22" stroke="#7799a6" strokeWidth="3" />
        <ellipse cx="56" cy="-15" rx="22" ry="8" fill="#9cb9bd" />
        <ellipse cx="56" cy="-15" rx="17" ry="5" stroke="#cce5e8" strokeWidth="2" />
      </g>
      <path d="M243 388L325 409L301 423L218 402Z" fill="#25616a" />
      <g transform="matrix(1 -.57 0 1 519 199)">
        <circle cx="6" cy="6" r="51" fill="#12535e" opacity=".23" />
        <circle cx="0" r="48" fill="#e2f5ef" />
        <circle cx="7" r="48" fill="#057768" />
        <circle cx="7" r="42" fill="#0ab58b" stroke="#e7fff3" strokeWidth="5" />
        <use href="#plus" transform="translate(7) scale(1.21)" color="white" />
      </g>
      <use href="#planter" transform="translate(92 350) scale(1.08)" />
      <use href="#planter" transform="translate(599 356) scale(1.18)" />
      <use href="#bush" transform="translate(545 389) scale(.9)" />
      <use href="#bush" transform="translate(509 411) scale(1.13)" />
      <use href="#bush" transform="translate(475 430) scale(.83)" />
      <use href="#planter" transform="translate(351 422) scale(.59)" />
      <use href="#planter" transform="translate(210 387) scale(.59)" />
    </svg>
  );
}
