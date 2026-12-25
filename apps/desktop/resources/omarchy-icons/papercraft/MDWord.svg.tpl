<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 1254 1254" role="img" aria-labelledby="title desc">
  <title id="title">MDWord</title>
  <desc id="desc">MDWord themed icon. Interwoven Markdown hashtag with four alternating crossings and consistent solid shadows on a transparent background.</desc>
  <!-- All ribbons share exactly the same shear. No background, gradients,
       raster images, strokes, masks, filters, or alpha-blended fills. -->
  <g transform="translate(-5 -11)">
    <g transform="matrix(1 0 -0.41 1 0 0)">
      <!-- Consistent physical depth: (8.92,12) in sheared coordinates,
           equivalent to a (4,12) screen-space offset. -->
      <g fill="{{ icon_shadow }}">
        <path d="M458 458H1238L1246.92 470V601H466.92L458 589Z"/>
        <path d="M537 679H1317L1325.92 691V822H545.92L537 810Z"/>
        <path d="M674 264H822L830.92 276V1012H682.92L674 1000Z"/>
        <path d="M934 264H1082L1090.92 276V1012H942.92L934 1000Z"/>
      </g>
      <!-- Four identical-width / identical-inclination front ribbons. -->
      <g fill="{{ icon_main }}">
        <rect x="458" y="458" width="780" height="131"/>
        <rect x="537" y="679" width="780" height="131"/>
        <rect x="674" y="264" width="148" height="736"/>
        <rect x="934" y="264" width="148" height="736"/>
      </g>
      <!-- Light from upper-left; four alternating over-under crossings.
           The shadows exist only on the underlying ribbon. -->
      <g fill="{{ icon_edge }}">
        <rect x="822" y="458" width="34" height="131"/>
        <rect x="1082" y="679" width="34" height="131"/>
        <rect x="934" y="589" width="148" height="38"/>
        <rect x="674" y="810" width="148" height="38"/>
      </g>
      <!-- Exposed thickness of the four overpassing edges. -->
      <g fill="{{ icon_shadow }}">
        <rect x="822" y="458" width="8.92" height="131"/>
        <rect x="1082" y="679" width="8.92" height="131"/>
        <rect x="934" y="589" width="148" height="12"/>
        <rect x="674" y="810" width="148" height="12"/>
      </g>
    </g>
  </g>
</svg>
