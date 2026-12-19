/* ЗГЕНЕРОВАНИЙ tools/oborona-sync.py з data/narrative/viraska.js — руками не правити.
   Місцевість «Оборони точки»: той самий формат VIRASKA_DATA, що читає
   pole.js, але лише плитки, тло, декор і стріла скелета; файли — у scene/
   (ліс karsiori, CC0 — scene/woods/LICENSE.md; стріла — спрайт «Шляху Міри»). */
window.VIRASKA_DATA = {
  "title": "Оборона точки — місцевість",
  "basePath": "games/oborona/scene/",
  "grid": {
    "surface": 26
  },
  "terrain": {
    "ground": {
      "mid": [
        "woods/ground-mid-1.png",
        "woods/ground-mid-2.png",
        "woods/ground-mid-3.png"
      ],
      "left": "woods/ground-left.png",
      "right": "woods/ground-right.png",
      "solo": "woods/ground-solo.png"
    },
    "platform": [
      "woods/platform-1.png",
      "woods/platform-2.png"
    ]
  },
  "backdrop": [
    "woods/bg-0-sky.png",
    "woods/bg-1-woods-far.png",
    "woods/bg-2-woods-mid.png",
    "woods/bg-3-woods-near.png",
    "woods/bg-4-bushes.png",
    "woods/bg-5-vines.png"
  ],
  "decor": {
    "scatter": [
      "woods/grass-1.png",
      "woods/grass-2.png",
      "woods/grass-3.png",
      "woods/mushroom-1.png",
      "woods/grass-1.png",
      "woods/mushroom-2.png"
    ]
  },
  "projectiles": {
    "arrow": {
      "l": "arrow_l.png"
    }
  }
};
