/**
 * The complete browser stylesheet of the plugin, assembled from the pure
 * style modules. This module must not import React or any component: the
 * build script reads it after `tsc` and bakes the text into the module meta,
 * so the DSH 0.4 renderer owns mounting and removing the `<style>` element.
 */
import { PLUGIN_STYLE } from './plugin-style.js'
import { GIF_STYLE } from './gif-style.js'
import { STUDIO_STYLE } from './studio-style.js'
import { INSPIRATION_STYLE } from './inspiration-style.js'
import { PROVIDER_PILL_STYLE } from './provider-pill-style.js'
import { CANVAS_CSS } from './tl/canvas-css.js'

/** Logical source path of the assembled stylesheet, stable across build machines. */
export const CLIENT_STYLE_PATH = 'src/client/styles.css'

/** Stylesheet text in the exact cascade order used since the first release. */
export const CLIENT_STYLE_TEXT = [PLUGIN_STYLE, GIF_STYLE, STUDIO_STYLE, INSPIRATION_STYLE, PROVIDER_PILL_STYLE, CANVAS_CSS].join('\n')