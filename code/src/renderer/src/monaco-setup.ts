/**
 * Monaco Editor — Electron + Vite 환경 워커 설정.
 * @monaco-editor/react가 사용하는 monaco 인스턴스를 로컬 패키지로 고정한다.
 *
 * 참고: Vite의 `?worker` suffix는 빌드 시 별도 web worker 번들 생성.
 */

import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';

import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

// Monaco가 web worker를 어떻게 만들지 알려준다.
self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string): Worker {
    switch (label) {
      case 'json':
        return new jsonWorker();
      case 'css':
      case 'scss':
      case 'less':
        return new cssWorker();
      case 'html':
      case 'handlebars':
      case 'razor':
        return new htmlWorker();
      case 'typescript':
      case 'javascript':
        return new tsWorker();
      default:
        return new editorWorker();
    }
  }
};

// @monaco-editor/react가 CDN이 아닌 우리가 import한 monaco 인스턴스를 쓰게 한다.
loader.config({ monaco });

// preload (loader.init은 Promise. 무시해도 동작하지만, 첫 사용 시 약간의 지연을 줄여준다.)
void loader.init();
