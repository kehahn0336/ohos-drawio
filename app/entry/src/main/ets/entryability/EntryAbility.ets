/*
 * Copyright (c) 2026 Huawei Device Co., Ltd.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { AbilityConstant, ConfigurationConstant, UIAbility, Want, abilityAccessCtrl, Permissions } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window, display } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { deviceInfo } from '@kit.BasicServicesKit';
import { fileShare } from '@kit.CoreFileKit';

const DOMAIN = 0x0000;
const TITLE_DECOR_HEIGHT_PX = 40;
const EXTERNAL_OPEN_URI = 'externalOpenUri';
const EXTERNAL_OPEN_SEQ = 'externalOpenSeq';

const DIR_PERMISSIONS: Array<Permissions> = [
  'ohos.permission.READ_WRITE_DOWNLOAD_DIRECTORY',
  'ohos.permission.READ_WRITE_DOCUMENTS_DIRECTORY',
  'ohos.permission.READ_WRITE_DESKTOP_DIRECTORY',
  'ohos.permission.READ_PASTEBOARD',
  'ohos.permission.FILE_ACCESS_PERSIST'
];

export default class EntryAbility extends UIAbility {
  private deviceForm: string = 'phone';

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    try {
      webview.WebviewController.customizeSchemes([
        { schemeName: 'drawio', isSupportCORS: true, isSupportFetch: true }
      ]);
    } catch (err) {
      hilog.error(DOMAIN, 'testTag', 'Failed to customizeSchemes. Cause: %{public}s', JSON.stringify(err));
    }
    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET);
    } catch (err) {
      hilog.error(DOMAIN, 'testTag', 'Failed to set colorMode. Cause: %{public}s', JSON.stringify(err));
    }
    this.handleExternalOpen(want);
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onCreate');
  }

  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    this.handleExternalOpen(want);
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onNewWant');
  }

  private externalOpenSeq: number = 0;

  // When the app is launched from the file manager ("open with") to open a
  // document, persist the temporary grant and hand the uri to the page so
  // draw.io can load it (Index.ets reads externalOpenUri after the page loads).
  private handleExternalOpen(want: Want): void {
    try {
      const uri: string = want.uri ?? '';
      hilog.info(DOMAIN, 'testTag', 'handleExternalOpen action=%{public}s uri=%{public}s',
        want.action ?? '', uri);
      if (uri.startsWith('file://') || uri.startsWith('content://')) {
        fileShare.persistPermission([{ uri: uri, operationMode: 3 }]).then(() => {
          hilog.info(DOMAIN, 'testTag', 'persisted external open uri: %{public}s', uri);
        }).catch((e: BusinessError) => {
          hilog.warn(DOMAIN, 'testTag', 'persistPermission external failed: %{public}s', JSON.stringify(e));
        });
        AppStorage.setOrCreate<string>(EXTERNAL_OPEN_URI, uri);
        AppStorage.setOrCreate<number>(EXTERNAL_OPEN_SEQ, ++this.externalOpenSeq);
      }
    } catch (e) {
      hilog.warn(DOMAIN, 'testTag', 'handleExternalOpen failed: %{public}s', JSON.stringify(e));
    }
  }

  onDestroy(): void {
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onDestroy');
  }

  private async requestDirPermissions(): Promise<void> {
    try {
      const atManager = abilityAccessCtrl.createAtManager();
      const tokenId: number = this.context.applicationInfo.accessTokenId;
      const need: Array<Permissions> = [];
      for (const perm of DIR_PERMISSIONS) {
        const status = await atManager.checkAccessToken(tokenId, perm);
        if (status === abilityAccessCtrl.GrantStatus.PERMISSION_DENIED) {
          need.push(perm);
        }
      }
      if (need.length > 0) {
        const result = await atManager.requestPermissionsFromUser(this.context, need);
        hilog.info(DOMAIN, 'testTag', 'permission request: %{public}s', JSON.stringify(result.authResults));
      } else {
        hilog.info(DOMAIN, 'testTag', 'all dir permissions already granted');
      }
    } catch (err) {
      hilog.error(DOMAIN, 'testTag', 'requestDirPermissions failed: %{public}s', JSON.stringify(err));
    }
  }

  // Identifies the device form factor. Foldables all report deviceType
  // 'phone', so we distinguish them by the fold APIs:
  //   - display.isFoldable()          : foldable vs plain phone
  //   - getFoldStatus() >= 11 (dual-axis combo states, e.g. 11/12/21/22) :
  //     tri-fold devices with two hinges
  //   - creaseRects.length            : number of creases (2 => tri-fold)
  //   - expanded aspect ratio         : book-style (阔折叠, ~1:1) vs flip-style
  //     (小折叠, tall ~2.3:1)
  private detectDeviceForm(): string {
    const t: string = deviceInfo.deviceType;
    if (t === '2in1') {
      return 'pc';
    }
    if (t === 'tablet') {
      return 'tablet';
    }
    // 阔折叠 (Pura X Max / wide-format foldables) report deviceType
    // 'widefold' — a wide-aspect screen that is naturally landscape; it never
    // locks an orientation (system default everywhere, incl. folded), unlike
    // the phone-style book/tri folds which force landscape only while folded.
    if (t === 'widefold') {
      return 'wide-fold';
    }
    try {
      if (!display.isFoldable()) {
        return 'phone';
      }
      const status: display.FoldStatus = display.getFoldStatus();
      let axes: number = 1;
      try {
        const crease = display.getCurrentFoldCreaseRegion();
        if (crease.creaseRects.length > 1) {
          axes = 2;
        }
      } catch (e) {
        // keep single-axis guess
      }
      if (axes === 2 || status >= display.FoldStatus.FOLD_STATUS_EXPANDED_WITH_SECOND_EXPANDED) {
        return 'tri-fold';
      }
      // Single-axis foldable. Split by the expanded screen's aspect ratio:
      //   - near-square (~1.0)   : book fold (双折叠, Mate X7)
      //   - wide (~1.3-1.6)      : wide fold (阔折叠, Pura X Max — runtime
      //     deviceType reports plain 'foldable', NOT 'widefold', so it used
      //     to land in book-fold and inherit its PORTRAIT bounce, which
      //     misrotates the wide screen)
      //   - tall (>2.0)          : flip fold (小折叠)
      const d = display.getDefaultDisplaySync();
      const w: number = Math.max(d.width, d.height);
      const h: number = Math.min(d.width, d.height);
      const ratio: number = w / h;
      hilog.info(DOMAIN, 'testTag', 'foldable size=%{public}dx%{public}d ratio=%{public}s', w, h, ratio.toFixed(2));
      if (ratio > 2.0) {
        return 'flip-fold';
      }
      if (ratio > 1.2) {
        return 'wide-fold';
      }
      return 'book-fold';
    } catch (e) {
      hilog.warn(DOMAIN, 'testTag', 'detectDeviceForm failed: %{public}s', JSON.stringify(e));
      return 'phone';
    }
  }

  private orientationTimer: number = -1;

  // Defers the orientation change until the fold/unfold transition has
  // settled. Applying it immediately (mid-animation) makes the system map the
  // request onto the in-between screen state and the picture flashes
  // 180°-upside-down for a frame (seen on the wide fold).
  private scheduleOrientation(status: display.FoldStatus): void {
    if (this.orientationTimer >= 0) {
      clearTimeout(this.orientationTimer);
    }
    this.orientationTimer = setTimeout(() => {
      this.orientationTimer = -1;
      this.applyOrientation(status);
    }, 700);
  }

  // Applies the window orientation:
  //   - plain phone: always landscape, still rotatable
  //     (USER_ROTATION_LANDSCAPE — diagram editing is a wide-screen activity).
  //   - book-fold / tri-fold / wide-fold (双/三/阔折叠): landscape on the
  //     folded phone-ratio screen (absolute LANDSCAPE — the outer screen is
  //     system-locked to portrait otherwise). When UNFOLDED each form has its
  //     own recovery: book-fold bounces PORTRAIT->UNSPECIFIED (a single
  //     UNSPECIFIED keeps the folded direction); tri-fold and wide-fold use
  //     AUTO_ROTATION (follows the sensor when unlocked / the lock direction
  //     when locked; UNSPECIFIED is ignored under the rotation lock and
  //     leaves the window stuck in landscape; absolute values are
  //     upside-down or 90°-off on the big screens).
  //   - flip-fold (小折叠): landscape on the folded phone-ratio screen, but
  //     follow the system default when unfolded (tall 21:9 inner screen
  //     landscape is too short).
  //   - pc / tablet: system default always.
  private applyOrientation(status: display.FoldStatus): void {
    const w: window.Window | undefined = AppStorage.get<window.Window>('windowClass');
    const setOri = (ori: window.Orientation): void => {
      if (w === undefined) {
        return;
      }
      w.setPreferredOrientation(ori).catch((e: BusinessError) => {
        hilog.warn(DOMAIN, 'testTag', 'setPreferredOrientation failed: %{public}s', JSON.stringify(e));
      });
      hilog.info(DOMAIN, 'testTag', 'orientation form=%{public}s status=%{public}d ori=%{public}d',
        this.deviceForm, status, ori);
    };
    if (this.deviceForm === 'phone') {
      setOri(window.Orientation.USER_ROTATION_LANDSCAPE);
    } else if (this.deviceForm === 'book-fold' || this.deviceForm === 'tri-fold' ||
      this.deviceForm === 'wide-fold') {
      // Unfolded = any expanded screen. The SDK enum only names 1 (EXPANDED)
      // and 11 (EXPANDED_WITH_SECOND_EXPANDED), but devices also report the
      // two-screen states as 13/14 — those are "unfolded" too and must keep
      // the natural system direction, not be forced sideways like the folded
      // phone-ratio screen. Compare numerically on purpose.
      const s: number = status as number;
      const unfolded: boolean = s === 1 || s === 11 || s === 13 || s === 14;
      if (!unfolded) {
        setOri(window.Orientation.LANDSCAPE);
      } else {
        if (this.deviceForm === 'book-fold') {
          // Book fold: bounce through PORTRAIT so the system drops the folded
          // screen's landscape state, then release to UNSPECIFIED — a single
          // UNSPECIFIED call keeps the folded direction (verified on the
          // book fold).
          if (w !== undefined) {
            w.setPreferredOrientation(window.Orientation.PORTRAIT).then((): Promise<void> => {
              return w.setPreferredOrientation(window.Orientation.UNSPECIFIED);
            }).catch((e: BusinessError) => {
              hilog.warn(DOMAIN, 'testTag', 'orientation refresh failed: %{public}s', JSON.stringify(e));
            });
            hilog.info(DOMAIN, 'testTag',
              'orientation form=book-fold unfolded, refresh via PORTRAIT->UNSPECIFIED');
          }
        } else if (this.deviceForm === 'tri-fold') {
          // tri-fold unfolded: follow the system/sensor direction. Absolute
          // values are wrong here — LANDSCAPE(2) shows up upside-down on the
          // triple screen and PORTRAIT_INVERTED spins the whole page 90°.
          // AUTO_ROTATION follows the sensor when unlocked (the wide triple
          // screen's natural direction, verified right-side-up) and the
          // rotation-lock direction when locked, which is exactly the
          // "follow sensor / follow lock" behaviour wanted.
          setOri(window.Orientation.AUTO_ROTATION);
        } else {
          // wide-fold unfolded: UNSPECIFIED is ignored while the rotation
          // lock is on (the window stays stuck in the folded landscape) —
          // same trap as the tri-fold. AUTO_ROTATION follows the sensor when
          // unlocked and the lock direction when locked.
          setOri(window.Orientation.AUTO_ROTATION);
        }
      }
    } else if (this.deviceForm === 'flip-fold') {
      const unfolded: boolean = status === display.FoldStatus.FOLD_STATUS_EXPANDED ||
        status === display.FoldStatus.FOLD_STATUS_EXPANDED_WITH_SECOND_EXPANDED;
      if (!unfolded) {
        setOri(window.Orientation.LANDSCAPE);
      } else {
        setOri(window.Orientation.UNSPECIFIED);
      }
    } else {
      hilog.info(DOMAIN, 'testTag', 'orientation form=%{public}s system default (status=%{public}d)',
        this.deviceForm, status);
    }
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    // Main window is created, set main page for this ability
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageCreate');

    const form: string = this.detectDeviceForm();
    this.deviceForm = form;
    AppStorage.setOrCreate<string>('deviceForm', form);
    hilog.info(DOMAIN, 'testTag', 'device form: %{public}s', form);

    try {
      display.on('foldStatusChange', (s: display.FoldStatus) => {
        hilog.info(DOMAIN, 'testTag', 'foldStatusChange: %{public}d', s);
        // Let the page re-measure the menu bar (drag-bar height) when the
        // fold state changes the window size (fold/unfold transitions).
        AppStorage.setOrCreate<number>('foldStatus', s);
        // Re-apply the orientation for the new fold state (foldables only):
        // unfolded screens follow the system; the folded phone-ratio screen
        // is forced landscape. Deferred until the transition settles so the
        // picture does not flash upside-down mid-animation.
        this.scheduleOrientation(s);
      });
    } catch (e) {
      hilog.warn(DOMAIN, 'testTag', 'foldStatusChange listen failed: %{public}s', JSON.stringify(e));
    }
    // Wide/宽折 foldables may report fold transitions through the display
    // mode (FULL = unfolded, MAIN/SUB = single phone-ratio screen) instead of
    // the fold-status event, so drive the same orientation logic from here.
    try {
      display.on('foldDisplayModeChange', (mode: display.FoldDisplayMode) => {
        hilog.info(DOMAIN, 'testTag', 'foldDisplayModeChange: %{public}d', mode);
        // The display mode alone is NOT a reliable fold-state signal — the
        // tri-fold reports mode 5 when fully expanded (FULL=1 is only the
        // plain book-fold). Always read the authoritative fold status; fall
        // back to the crude mode mapping only if the read fails.
        let status: display.FoldStatus = display.FoldStatus.FOLD_STATUS_UNKNOWN;
        try {
          status = display.getFoldStatus();
        } catch (e) {
          status = mode === display.FoldDisplayMode.FOLD_DISPLAY_MODE_FULL ?
            display.FoldStatus.FOLD_STATUS_EXPANDED : display.FoldStatus.FOLD_STATUS_FOLDED;
        }
        if (status === display.FoldStatus.FOLD_STATUS_UNKNOWN) {
          status = mode === display.FoldDisplayMode.FOLD_DISPLAY_MODE_FULL ?
            display.FoldStatus.FOLD_STATUS_EXPANDED : display.FoldStatus.FOLD_STATUS_FOLDED;
        }
        AppStorage.setOrCreate<number>('foldStatus', status);
        this.scheduleOrientation(status);
      });
    } catch (e) {
      hilog.warn(DOMAIN, 'testTag', 'foldDisplayModeChange listen failed: %{public}s', JSON.stringify(e));
    }

    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(DOMAIN, 'testTag', 'Failed to load the content. Cause: %{public}s', JSON.stringify(err));
        return;
      }
      hilog.info(DOMAIN, 'testTag', 'Succeeded in loading the content.');
      // Request dir permissions once the page is ready so the grant dialog
      // reliably appears; these are also required by fileShare.persistPermission.
      this.requestDirPermissions();
      try {
        // PC-style immersive for both 2in1 and tablet: hide the window
        // decoration so the content fills the window; the three window buttons
        // are tracked so the draw.io menu bar can avoid them.
        // Phone (incl. foldables, whose deviceType is 'phone'): immersive —
        // hide the status/navigation bars so the canvas fills the screen.
        // Orientation is applied per form + current fold state (see
        // applyOrientation): foldables adapt live to fold/unfold transitions.
        if (deviceInfo.deviceType === 'phone') {
          const mainWindow: window.Window = windowStage.getMainWindowSync();
          AppStorage.setOrCreate<window.Window>('windowClass', mainWindow);
          mainWindow.setWindowLayoutFullScreen(true);
          mainWindow.setWindowSystemBarEnable([]);
          let status: display.FoldStatus = display.FoldStatus.FOLD_STATUS_EXPANDED;
          try {
            if (this.deviceForm !== 'phone') {
              status = display.getFoldStatus();
            }
          } catch (e) {
            hilog.warn(DOMAIN, 'testTag', 'getFoldStatus failed: %{public}s', JSON.stringify(e));
          }
          this.applyOrientation(status);
        } else if (deviceInfo.deviceType === '2in1' || deviceInfo.deviceType === 'tablet') {
          const mainWindow: window.Window = windowStage.getMainWindowSync();
          AppStorage.setOrCreate<window.Window>('windowClass', mainWindow);
          if (deviceInfo.deviceType === 'tablet') {
            mainWindow.setWindowLayoutFullScreen(true);
            mainWindow.setWindowSystemBarEnable([]);
          }
          mainWindow.setWindowDecorVisible(false);
          mainWindow.on('windowTitleButtonRectChange', (rect: window.TitleButtonRect) => {
            AppStorage.setOrCreate<number>('titleBtnWidth', rect.width);
            hilog.info(DOMAIN, 'testTag', 'title btn rect: w=%{public}d h=%{public}d',
              rect.width, rect.height);
          });
          // Floating window (not fullscreen, not free multi-window): show the
          // title bar so the min/max/close buttons sit together at top-right.
          if (deviceInfo.deviceType === 'tablet') {
            mainWindow.on('windowSizeChange', () => {
              // Use the real window mode (FULLSCREEN vs floating) instead of
              // comparing rect/display sizes: their units differ and cannot
              // tell a wide floating window apart from fullscreen.
              window.getGlobalWindowMode().then((mode: number) => {
                const isFree = mainWindow.isInFreeWindowMode();
                const isFull = mode === 1;  // WINDOW_MODE_FULLSCREEN
                hilog.info(DOMAIN, 'testTag', 'win free=%{public}s full=%{public}s mode=%{public}d',
                  isFree ? 'y' : 'n', isFull ? 'y' : 'n', mode);
                if (isFree || isFull) {
                  // Fullscreen / free multi-window: immersive.
                  mainWindow.setWindowLayoutFullScreen(true);
                  mainWindow.setWindowSystemBarEnable([]);
                  mainWindow.setWindowDecorVisible(false);
                } else {
                  // Floating window: system default ("three dots" + close).
                  mainWindow.setWindowLayoutFullScreen(false);
                  mainWindow.setWindowSystemBarEnable(['status', 'navigation']);
                  mainWindow.setWindowDecorVisible(true);
                }
              }).catch((e: Error) => {
                hilog.warn(DOMAIN, 'testTag', 'getGlobalWindowMode failed: %{public}s', JSON.stringify(e));
              });
            });
          }
          hilog.info(DOMAIN, 'testTag', 'immersive layout ready');
        }
      } catch (e) {
        hilog.error(DOMAIN, 'testTag', 'Failed to setup window. Cause: %{public}s', JSON.stringify(e));
      }
    });
  }

  onWindowStageDestroy(): void {
    // Main window is destroyed, release UI related resources
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageDestroy');
    try {
      display.off('foldStatusChange');
    } catch (e) {
      // ignore
    }
  }

  onForeground(): void {
    // Ability has brought to foreground
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onForeground');
  }

  onBackground(): void {
    // Ability has back to background
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onBackground');
  }
}