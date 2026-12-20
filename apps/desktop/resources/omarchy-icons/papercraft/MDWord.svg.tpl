<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <title>MDWord</title>
  <desc>MDWord themed icon. A page seen from the front, with a heading, lines of text, and a pencil, each piece with a hard shadow.</desc>
  <defs>
    <linearGradient id="main" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="{{ icon_main }}"/>
      <stop offset="1" stop-color="{{ icon_main_end }}"/>
    </linearGradient>
  </defs>
  <g transform="translate(256 256) scale(1.2) translate(-256 -256)">
    <!-- The page; one hard shadow, as Hype's slides. -->
    <rect x="92" y="72" width="280" height="348" rx="20" fill="{{ icon_shadow }}" transform="translate(0 8)"/>
    <rect x="92" y="72" width="280" height="348" rx="20" fill="{{ icon_paper }}"/>
    <!-- Heading. -->
    <rect x="124" y="108" width="148" height="28" rx="14" fill="url(#main)"/>
    <!-- Body text. -->
    <g fill="{{ icon_ink }}">
      <rect x="124" y="168" width="196" height="16" rx="8"/>
      <rect x="124" y="204" width="168" height="16" rx="8"/>
      <rect x="124" y="240" width="132" height="16" rx="8"/>
      <rect x="124" y="312" width="108" height="16" rx="8"/>
    </g>
    <!-- The pencil, writing the open line. -->
    <g transform="translate(292 214) rotate(38)">
      <rect x="0" y="0" width="28" height="132" rx="10" fill="{{ icon_shadow }}" transform="translate(0 6)"/>
      <rect x="0" y="0" width="28" height="132" rx="10" fill="{{ icon_mark }}"/>
      <rect x="0" y="0" width="28" height="28" rx="8" fill="{{ icon_shadow }}" opacity=".28"/>
      <path d="M0 132h28l-14 28Z" fill="{{ icon_shadow }}" transform="translate(0 6)"/>
      <path d="M0 132h28l-14 28Z" fill="{{ icon_paper }}"/>
      <path d="M10 148h8l-4 12Z" fill="{{ icon_ink }}"/>
    </g>
  </g>
</svg>
