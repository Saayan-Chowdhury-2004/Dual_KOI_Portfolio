/**
 * Art asset URLs for the red frame border, red card brocade, WB map, portrait set,
 * coin icons, idle-scroll art and the four wide flower scrolls.
 *
 * Assets live as real WebP files under `./art/` and are imported with `?url` so the
 * bundler emits hashed, cacheable files instead of embedding base64 data URIs in JS.
 */
import redKoiBorderUrl from "./art/red-koi-border.webp?url";
import wbMapUrl from "./art/wb-map.webp?url";
import flowerCol1Url from "./art/flower-col-1.webp?url";
import flowerCol2Url from "./art/flower-col-2.webp?url";
import flowerCol3Url from "./art/flower-col-3.webp?url";
import flowerCol4Url from "./art/flower-col-4.webp?url";
import redCardTextureUrl from "./art/red-card-texture.webp?url";
import iconSunUrl from "./art/icon-sun.webp?url";
import iconMoonUrl from "./art/icon-moon.webp?url";
import iconFlashlightUrl from "./art/icon-flashlight.webp?url";
import iconFlashlightOffUrl from "./art/icon-flashlight-off.webp?url";
import iconGithubUrl from "./art/icon-github.webp?url";
import iconLinkedinUrl from "./art/icon-linkedin.webp?url";
import iconProfileCoinUrl from "./art/icon-profile-coin.webp?url";
import idleScrollRollerUrl from "./art/idle-scroll-roller.webp?url";
import idleScrollBodyUrl from "./art/idle-scroll-body.webp?url";
import portraitDefaultUrl from "./art/portrait-default.webp?url";
import portraitInkUrl from "./art/portrait-ink.webp?url";
import portraitRealUrl from "./art/portrait-real.webp?url";

export const RED_KOI_BORDER_URI = redKoiBorderUrl;
export const WB_MAP_URI = wbMapUrl;
export const FLOWER_COL_1_URI = flowerCol1Url;
export const FLOWER_COL_2_URI = flowerCol2Url;
export const FLOWER_COL_3_URI = flowerCol3Url;
export const FLOWER_COL_4_URI = flowerCol4Url;
export const RED_CARD_TEXTURE_URI = redCardTextureUrl;
export const ICON_SUN_URI = iconSunUrl;
export const ICON_MOON_URI = iconMoonUrl;
export const ICON_FLASHLIGHT_URI = iconFlashlightUrl;
export const ICON_FLASHLIGHT_OFF_URI = iconFlashlightOffUrl;
export const ICON_GITHUB_URI = iconGithubUrl;
export const ICON_LINKEDIN_URI = iconLinkedinUrl;
export const ICON_PROFILE_COIN_URI = iconProfileCoinUrl;
export const IDLE_SCROLL_ROLLER_URI = idleScrollRollerUrl;
export const IDLE_SCROLL_BODY_URI = idleScrollBodyUrl;
export const KOI_PORTRAIT_DEFAULT_URI = portraitDefaultUrl;
export const KOI_PORTRAIT_INK_URI = portraitInkUrl;
export const KOI_PORTRAIT_REAL_URI = portraitRealUrl;
