/**
 * Copyright (c) 2006-2024, JGraph Holdings Ltd
 * Copyright (c) 2006-2024, draw.io AG
 */
// Overrides of global vars need to be pre-loaded
window.DRAWIO_PUBLIC_BUILD = true;
window.EXPORT_URL = 'REPLACE_WITH_YOUR_IMAGE_SERVER';
window.DRAWIO_BASE_URL = null; // Replace with path to base of deployment, e.g. https://www.example.com/folder
window.DRAWIO_VIEWER_URL = null; // Replace your path to the viewer js, e.g. https://www.example.com/js/viewer.min.js
window.DRAWIO_LIGHTBOX_URL = null; // Replace with your lightbox URL, eg. https://www.example.com
window.DRAW_MATH_URL = 'math4/es5';
window.DRAWIO_CONFIG = null; // Replace with your custom draw.io configurations. For more details, https://www.drawio.com/doc/faq/configure-diagram-editor
urlParams['sync'] = 'manual';

// Disable cloud service integrations (Google Drive, Dropbox, OneDrive).
// Graphcraft is an offline local app without the INTERNET permission, so
// loading these SDKs only produces ERR_INTERNET_DISCONNECTED errors at
// startup. Set here (PreConfig loads before app.min.js) so the gapi/db/od
// checks in App.main()/init() see the flags.
urlParams['gapi'] = '0';
urlParams['db'] = '0';
urlParams['od'] = '0';

// Open files in the current window instead of a new one: the single ArkWeb
// WebView has no real multi-window, and the "open in new window" path
// (window.geOpenWindow -> window.open) loses the current editor. Setting
// openInSameWin=1 makes geOpenWindow take its fallback path (open here).
urlParams['openInSameWin'] = '1';

// Follow the system appearance: draw.io picks its theme from
// prefers-color-scheme, which the Web component maps to the system dark mode
// (WebDarkMode.Auto is set on the Web component in Index.ets).
urlParams['dark'] = 'auto';
