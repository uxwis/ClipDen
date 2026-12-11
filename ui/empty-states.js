"use strict";

// Native SVG timelines keep the lid, card and soft landing in one continuous loop.
// Each illustration has its own gradient IDs, including when another view is hidden.
window.ClipDenEmpty = (() => {
  let serial = 0;
  const duration = "5.6s";
  const palette = {
    pearl: "#f7fcff", ice: "#d8edf4", sky: "#a9d7ed", blue: "#20afff",
    green: "#5ad363", mint: "#b7f7ef", cyan: "#03dfef", glass: "#ecffff",
  };
  const timeline = (type, values, times, attribute, brief = false) => {
    const tag = type ? "animateTransform" : "animate";
    const spline = Array(values.split(";").length - 1).fill(".4 0 .2 1").join(";");
    return `<${tag} attributeName="${attribute || "transform"}" ${type ? `type="${type}"` : ""}
      values="${values}" keyTimes="${times}" ${brief ? 'dur="1.1s" fill="freeze"' : `dur="${duration}" repeatCount="indefinite"`}
      calcMode="spline" keySplines="${spline}"/>`;
  };

  function videoCard(id, tagged) {
    return `<rect x="-21" y="-15" width="42" height="30" rx="7" fill="url(#${id}-glass)" stroke="#e2ffff" stroke-width="1.2"/>
      ${tagged ? '<path d="m-8-5 6-3 11 8-8 8-9-7Z" fill="#20afff"/><circle cx="-3" cy="-2" r="1.4" fill="#c7fbfa"/>' :
        '<path d="m-4-6 10 6-10 6Z" fill="#1689c1" stroke="#1689c1" stroke-linejoin="round"/>'}`;
  }

  function folderCards(id) {
    const cards = [
      { x: 184, y: 75, angle: 9, peak: 69, drop: 164, offset: .40, opacity: .63 },
      { x: 141, y: 78, angle: -12, peak: 72, drop: 153, offset: .22, opacity: .8 },
      { x: 161, y: 84, angle: -3, peak: 77, drop: 161, offset: .04, opacity: 1 },
    ];
    return cards.map(({ x, y, angle, peak, drop, offset, opacity }) => `
      <g class="empty-batch-card" transform="translate(${x} ${y})" opacity="${opacity}">
        ${timeline("translate", `${x} ${y};${x} ${y};${x} ${peak};${drop} 108;${drop} 143;${x} ${y};${x} ${y}`,
          [0, offset, offset + .10, offset + .19, offset + .27, .85, 1].map(time => time.toFixed(2)).join(";"))}
        ${timeline("", `${opacity};${opacity};1;0;0;${opacity}`,
          [0, offset, offset + .15, offset + .27, .85, 1].map(time => time.toFixed(2)).join(";"), "opacity")}
        <g transform="rotate(${angle}) scale(.76)">${videoCard(id, false)}</g>
      </g>`).join("");
  }

  function illustration(scene) {
    const id = "empty-material-" + ++serial;
    const receiving = scene === "import" || scene === "tags";
    const importingFolder = scene === "folder-import";
    const relinking = scene === "relink-search";
    const searching = scene === "search" || relinking;
    const animate = (type, values, times, attribute) => timeline(type, values, times, attribute, relinking);
    const preparing = scene === "preparing";
    const resting = scene === "reconnect";
    const lid = importingFolder ? "-16 160 104;-18 160 104;-17 160 104;-14 160 104;-16 160 104"
      : relinking ? "0 160 104;-11 160 104;-5 160 104;0 160 104"
        : searching ? "-7 160 104;-18 160 104;3 160 104;-7 160 104"
      : resting ? "-4 160 104;-11 160 104;-4 160 104;-4 160 104"
        : "-8 160 104;-20 160 104;-20 160 104;-3 160 104;-8 160 104";
    const lidTimes = searching || resting ? "0;.3;.65;1" : "0;.22;.44;.68;1";
    const card = receiving ? "160 66;160 57;160 116;160 148;160 66"
      : searching ? "139 79;178 73;149 78;139 79" : "160 83;160 67;160 83";
    const cardTimes = receiving ? "0;.18;.45;.58;1" : searching ? "0;.32;.68;1" : "0;.5;1";
    const opacity = receiving ? "0;1;1;0;0" : resting ? ".35;.65;.35" : "1;.9;1";
    const opacityTimes = receiving ? "0;.12;.44;.58;1" : "0;.5;1";

    return `<svg viewBox="0 0 320 260" fill="none" xmlns="http://www.w3.org/2000/svg"
      data-empty-animation="${scene}"${importingFolder ? ' class="import-scene"' : ""} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="${id}-pearl" x1="100" y1="137" x2="216" y2="219" gradientUnits="userSpaceOnUse">
          <stop stop-color="${palette.pearl}"/><stop offset=".42" stop-color="${palette.ice}"/>
          <stop offset=".8" stop-color="${palette.sky}"/><stop offset="1" stop-color="${palette.blue}"/>
        </linearGradient>
        <linearGradient id="${id}-rim" x1="84" y1="110" x2="238" y2="142" gradientUnits="userSpaceOnUse">
          <stop stop-color="${palette.green}"/><stop offset=".45" stop-color="${palette.mint}"/><stop offset="1" stop-color="${palette.blue}"/>
        </linearGradient>
        <linearGradient id="${id}-inside" x1="104" y1="109" x2="219" y2="144" gradientUnits="userSpaceOnUse">
          <stop stop-color="#116b6c"/><stop offset="1" stop-color="#123b5a"/>
        </linearGradient>
        <linearGradient id="${id}-lid" x1="93" y1="63" x2="226" y2="102" gradientUnits="userSpaceOnUse">
          <stop stop-color="#baf3ac"/><stop offset=".32" stop-color="#5ad363"/>
          <stop offset=".68" stop-color="#60dacf"/><stop offset="1" stop-color="#20afff"/>
        </linearGradient>
        <linearGradient id="${id}-glass" x1="-20" y1="-15" x2="20" y2="15" gradientUnits="userSpaceOnUse">
          <stop stop-color="${palette.glass}"/><stop offset="1" stop-color="#93e5ef"/>
        </linearGradient>
        <radialGradient id="${id}-light"><stop stop-color="${palette.cyan}" stop-opacity=".22"/><stop offset="1" stop-color="${palette.cyan}" stop-opacity="0"/></radialGradient>
        <filter id="${id}-soft" x="-40%" y="-150%" width="180%" height="400%"><feGaussianBlur stdDeviation="5"/></filter>
      </defs>
      <ellipse cx="160" cy="226" rx="76" ry="8" fill="#000" opacity=".35" filter="url(#${id}-soft)"/>
      <ellipse cx="160" cy="224" rx="82" ry="16" fill="url(#${id}-light)">
        ${animate("", ".45;.9;.45", "0;.5;1", "opacity")}
      </ellipse>
      <g class="empty-float-motion">
        ${animate("translate", importingFolder ? "0 0;0 -3;0 0" : "0 0;0 -8;0 0", "0;.5;1")}
        <g transform="translate(160 213)"><g class="empty-catch-motion">
          ${receiving ? timeline("scale", "1 1;1 1;1.035 .96;.985 1.025;1 1", "0;.44;.57;.7;1") : ""}
          <g transform="translate(-160 -213)">
            <path d="M107 104h106c10 0 17 7 21 17l7 17c2 7-3 11-14 11H93c-11 0-16-4-14-11l7-17c4-10 11-17 21-17Z" fill="url(#${id}-rim)" stroke="#d4faff" stroke-width="1.3"/>
            <path class="empty-box-opening" d="M109 111h102c7 0 11 4 14 11l6 12c2 4-1 6-8 6H97c-7 0-10-2-8-6l6-12c3-7 7-11 14-11Z" fill="url(#${id}-inside)"/>
            <g class="empty-lid-position"><g class="empty-lid-motion">
              ${animate("rotate", lid, lidTimes)}
              <path d="M105 65h109c10 0 15 4 19 12l6 12c3 7-2 12-12 13H94c-12 0-17-5-13-12l9-14c4-7 7-11 15-11Z" fill="url(#${id}-lid)" stroke="#d5f8f1" stroke-width="1.2"/>
              <path d="M98 75h121c4 0 7 2 9 6l3 5c2 3 0 5-6 5H94c-5 0-7-2-5-5l4-6c1-3 3-5 5-5Z" fill="#e0fff7" opacity=".22"/>
              <path d="M91 97h139" stroke="#ecfffc" stroke-opacity=".6" stroke-width="1.4" stroke-linecap="round"/>
            </g></g>
            ${importingFolder ? folderCards(id) : `<g class="empty-card-motion">
              ${animate("translate", card, cardTimes)}
              ${animate("", opacity, opacityTimes, "opacity")}
              <g transform="rotate(-8)">${relinking
                ? `<circle r="17" fill="url(#${id}-glass)" stroke="${palette.glass}" stroke-width="1.6"/>
                  <path d="m12 12 11 11" stroke="${palette.glass}" stroke-width="5" stroke-linecap="round"/>
                  <path d="m-4-6 10 6-10 6Z" fill="#1689c1"/>`
                : videoCard(id, scene === "tags")}</g>
            </g>`}
            <path d="M80 137c46 8 114 8 160 0l-8 57c-2 13-10 20-24 20h-96c-14 0-22-7-24-20Z" fill="url(#${id}-pearl)"/>
            <path d="M81 138c45 9 113 9 158 0" stroke="#f0ffff" stroke-opacity=".85" stroke-width="2"/>
            <path d="m89 149 6 44c1 8 6 13 14 14" stroke="#f4ffff" stroke-opacity=".6" stroke-width="2" stroke-linecap="round"/>
            <image href="icon.svg" x="142" y="158" width="36" height="36">
              ${preparing ? timeline("", ".5;1;.5;1;.5", "0;.25;.5;.75;1", "opacity") : ""}
            </image>
          </g>
        </g></g>
      </g>
    </svg>`;
  }

  function setMotion(root, enabled) {
    for (const svg of root.querySelectorAll("svg[data-empty-animation]")) {
      const relink = svg.dataset.emptyAnimation === "relink-search";
      if (enabled && (!relink || svg.parentElement.dataset.state === "searching")) svg.unpauseAnimations();
      else if (!svg.animationsPaused()) {
        svg.pauseAnimations();
        svg.setCurrentTime(0);
      }
    }
  }

  return { illustration, setMotion };
})();
