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

const DIR_PERMISSIONS: Array<Permissions> = [
  'ohos.permission.READ_WRITE_DOWNLOAD_DIRECTORY',
  'ohos.permission.READ_WRITE_DOCUMENTS_DIRECTORY',
  'ohos.permission.READ_WRITE_DESKTOP_DIRECTORY',
  'ohos.permission.READ_PASTEBOARD',
  'ohos.permission.FILE_ACCESS_PERSIST'
];

export default class EntryAbility extends UIAbility {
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

  // When the app is launched from the file manager ("open with") to open a
  // document, persist the temporary grant and hand the uri to the page so
  // draw.io can load it (Index.ets reads externalOpenUri after the page loads).
  private handleExternalOpen(want: Want): void {
    try {
      const uri: string = want.uri ?? '';
      if (uri.startsWith('file://') || uri.startsWith('content://')) {
        fileShare.persistPermission([{ uri: uri, operationMode: 3 }]).then(() => {
          hilog.info(DOMAIN, 'testTag', 'persisted external open uri: %{public}s', uri);
        }).catch((e: BusinessError) => {
          hilog.warn(DOMAIN, 'testTag', 'persistPermission external failed: %{public}s', JSON.stringify(e));
        });
        AppStorage.setOrCreate<string>(EXTERNAL_OPEN_URI, uri);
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

  onWindowStageCreate(windowStage: window.WindowStage): void {
    // Main window is created, set main page for this ability
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageCreate');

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
        if (deviceInfo.deviceType === '2in1' || deviceInfo.deviceType === 'tablet') {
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