/**
 * Archive Scroll photography, as thumb/full WebP URL pairs.
 *
 * - `thumb` is a 600 px-wide WebP used by the marquee cards.
 * - `full` is the native-size WebP loaded only when the lightbox opens.
 *
 * This module is imported dynamically (see `loadGalleryMedia`), so neither the URLs
 * nor the images are part of the initial JS payload.
 */
import sihAwardThumb from "./art/gallery/sih-award-600.webp?url";
import sihAwardFull from "./art/gallery/sih-award.webp?url";
import sihPhotoThumb from "./art/gallery/sih-photo-600.webp?url";
import sihPhotoFull from "./art/gallery/sih-photo.webp?url";
import ihmmcStageThumb from "./art/gallery/ihmmc-stage-600.webp?url";
import ihmmcStageFull from "./art/gallery/ihmmc-stage.webp?url";
import ihmmcPortraitThumb from "./art/gallery/ihmmc-portrait-600.webp?url";
import ihmmcPortraitFull from "./art/gallery/ihmmc-portrait.webp?url";
import meditechCertThumb from "./art/gallery/meditech-cert-600.webp?url";
import meditechCertFull from "./art/gallery/meditech-cert.webp?url";
import meditechStageThumb from "./art/gallery/meditech-stage-600.webp?url";
import meditechStageFull from "./art/gallery/meditech-stage.webp?url";
import hclGuviThumb from "./art/gallery/hcl-guvi-600.webp?url";
import hclGuviFull from "./art/gallery/hcl-guvi.webp?url";
import esummitThumb from "./art/gallery/esummit-600.webp?url";
import esummitFull from "./art/gallery/esummit.webp?url";
import be10xThumb from "./art/gallery/be10x-600.webp?url";
import be10xFull from "./art/gallery/be10x.webp?url";
import chiefGuestThumb from "./art/gallery/chief-guest-600.webp?url";
import chiefGuestFull from "./art/gallery/chief-guest.webp?url";
import eisf2026StageThumb from "./art/gallery/eisf-2026-stage-600.webp?url";
import eisf2026StageFull from "./art/gallery/eisf-2026-stage.webp?url";
import eisf2026TeamThumb from "./art/gallery/eisf-2026-team-600.webp?url";
import eisf2026TeamFull from "./art/gallery/eisf-2026-team.webp?url";
import eisf2024DemoThumb from "./art/gallery/eisf-2024-demo-600.webp?url";
import eisf2024DemoFull from "./art/gallery/eisf-2024-demo.webp?url";
import isroPosterThumb from "./art/gallery/isro-poster-600.webp?url";
import isroPosterFull from "./art/gallery/isro-poster.webp?url";
import isroUavFleetThumb from "./art/gallery/isro-uav-fleet-600.webp?url";
import isroUavFleetFull from "./art/gallery/isro-uav-fleet.webp?url";
import isroFundingThumb from "./art/gallery/isro-funding-600.webp?url";
import isroFundingFull from "./art/gallery/isro-funding.webp?url";
import isroTeamLabThumb from "./art/gallery/isro-team-lab-600.webp?url";
import isroTeamLabFull from "./art/gallery/isro-team-lab.webp?url";
import guestTalkSessionThumb from "./art/gallery/guest-talk-session-600.webp?url";
import guestTalkSessionFull from "./art/gallery/guest-talk-session.webp?url";

export interface GalleryMediaEntry {
  readonly thumb: string;
  readonly full: string;
}

export const SIH_AWARD_URI: GalleryMediaEntry = { thumb: sihAwardThumb, full: sihAwardFull };
export const SIH_PHOTO_URI: GalleryMediaEntry = { thumb: sihPhotoThumb, full: sihPhotoFull };
export const IHMMC_STAGE_URI: GalleryMediaEntry = { thumb: ihmmcStageThumb, full: ihmmcStageFull };
export const IHMMC_PORTRAIT_URI: GalleryMediaEntry = {
  thumb: ihmmcPortraitThumb,
  full: ihmmcPortraitFull,
};
export const MEDITECH_CERT_URI: GalleryMediaEntry = {
  thumb: meditechCertThumb,
  full: meditechCertFull,
};
export const MEDITECH_STAGE_URI: GalleryMediaEntry = {
  thumb: meditechStageThumb,
  full: meditechStageFull,
};
export const HCL_GUVI_URI: GalleryMediaEntry = { thumb: hclGuviThumb, full: hclGuviFull };
export const ESUMMIT_URI: GalleryMediaEntry = { thumb: esummitThumb, full: esummitFull };
export const BE10X_URI: GalleryMediaEntry = { thumb: be10xThumb, full: be10xFull };
export const CHIEF_GUEST_URI: GalleryMediaEntry = {
  thumb: chiefGuestThumb,
  full: chiefGuestFull,
};
export const EISF_2026_STAGE_URI: GalleryMediaEntry = {
  thumb: eisf2026StageThumb,
  full: eisf2026StageFull,
};
export const EISF_2026_TEAM_URI: GalleryMediaEntry = {
  thumb: eisf2026TeamThumb,
  full: eisf2026TeamFull,
};
export const EISF_2024_DEMO_URI: GalleryMediaEntry = {
  thumb: eisf2024DemoThumb,
  full: eisf2024DemoFull,
};
export const ISRO_POSTER_URI: GalleryMediaEntry = {
  thumb: isroPosterThumb,
  full: isroPosterFull,
};
export const ISRO_UAV_FLEET_URI: GalleryMediaEntry = {
  thumb: isroUavFleetThumb,
  full: isroUavFleetFull,
};
export const ISRO_FUNDING_URI: GalleryMediaEntry = {
  thumb: isroFundingThumb,
  full: isroFundingFull,
};
export const ISRO_TEAM_LAB_URI: GalleryMediaEntry = {
  thumb: isroTeamLabThumb,
  full: isroTeamLabFull,
};
export const GUEST_TALK_SESSION_URI: GalleryMediaEntry = {
  thumb: guestTalkSessionThumb,
  full: guestTalkSessionFull,
};
