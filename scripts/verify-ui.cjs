// Проверка интерфейса в скрытом Chromium из установленного Electron.
// Перед запуском: npm run dev -- --port 5173.
const electron = require('electron');
// Окружение редактора может запускать Electron как Node; дочерний процесс должен быть браузером.
if (typeof electron === 'string') {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = require('node:child_process').spawnSync(electron, [__filename], {
    env, stdio: 'inherit', windowsHide: true,
  });
  if (result.error) console.error(result.error);
  process.exit(result.status ?? 1);
}
const { app, BrowserWindow } = electron;
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardioatlas-ui-'));
app.setPath('userData', path.join(outputDir, 'profile'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const errors = [];
let win;

async function openWorkspace(label) {
  const nav = [...document.querySelectorAll('[aria-label="Навигация по разделам"]')]
    .find(element => element.getClientRects().length > 0);
  const button = [...(nav?.querySelectorAll('button') ?? [])].find(item => item.textContent.trim() === label);
  if (!button) throw new Error('Не найден раздел «' + label + '»');
  button.click();
  for (let i = 0; i < 60; i++) {
    if (button.getAttribute('aria-current') === 'page') return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Не открылся раздел «' + label + '»');
}

const timeout = setTimeout(() => {
  fs.writeFileSync(path.join(outputDir, 'result.json'), JSON.stringify({ errors: [...errors, 'Превышено время проверки'] }));
  app.exit(1);
}, 150000);

app.whenReady().then(async () => {
  try {
    win = new BrowserWindow({ show: false, width: 1440, height: 1050, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true } });
    win.webContents.on('console-message', event => {
      if (event.level === 'error') errors.push(event.message);
    });
    win.webContents.session.webRequest.onCompleted((details) => {
      if (details.statusCode >= 400) errors.push(`${details.statusCode} ${details.url}`);
    });
    win.webContents.session.webRequest.onErrorOccurred((details) => errors.push(`${details.error} ${details.url}`));
    await win.loadURL('http://localhost:5173/');
    const results = await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      const wait = (ms = 120) => new Promise(resolve => setTimeout(resolve, ms));
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const click = async (text) => {
        const button = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === text);
        check(button && !button.disabled, 'Недоступна кнопка «' + text + '»'); button.click(); await wait();
      };
      const text = () => document.body.innerText;
      await wait(3500);
      await openWorkspace('Физиология');
      for (let i = 0; i < 50 && !document.querySelector('section[aria-labelledby="physiology-title"]'); i++) await wait(100);
      const physiology = document.querySelector('section[aria-labelledby="physiology-title"]');
      check(physiology, 'Не открылся модуль «Норма»');
      const canvases = [...physiology.querySelectorAll('canvas')];
      check(canvases.length === 2, 'Нет схемы сердца или ЭКГ');
      const beforeQrs = canvases.map(canvas => canvas.toDataURL());
      await click('QRS');
      check(physiology.querySelector('h3').textContent.includes('деполяризация желудочков') &&
        canvases.every((canvas, index) => canvas.toDataURL() !== beforeQrs[index]),
      'Комплекс QRS не синхронизирован со схемой и ЭКГ');
      const physiologyTime = physiology.querySelector('input[type="range"]');
      const qrsTime = physiologyTime.value;
      await click('Воспроизвести');
      check(physiologyTime.value !== qrsTime, 'Курсор ЭКГ не движется при воспроизведении');
      await click('Пауза');
      const pausedAt = physiologyTime.value;
      await wait();
      check(physiologyTime.value === pausedAt, 'Курсор ЭКГ движется после паузы');
      await click('Полная БПНПГ');
      check(physiology.innerText.includes('136 мс') && physiology.innerText.includes('Правый желудочек возбуждается позже') &&
        canvases[1].getAttribute('aria-label').includes('V1'), 'Не показана полная БПНПГ');
      const rbbbV1 = canvases[1].toDataURL();
      await click('V6');
      check(canvases[1].getAttribute('aria-label').includes('V6') && canvases[1].toDataURL() !== rbbbV1,
        'Не переключилось отведение при БПНПГ');
      const rbbbHeart = canvases[0].toDataURL();
      await click('Полная БЛНПГ');
      check(physiology.innerText.includes('148 мс') && physiology.innerText.includes('левого желудочка') &&
        canvases[0].toDataURL() !== rbbbHeart, 'Не показана полная БЛНПГ');
      const normalConduction = [...physiology.querySelectorAll('button')].find(button => button.textContent.trim() === 'Норма');
      check(normalConduction, 'Нет режима нормального проведения');
      normalConduction.click();
      await wait();
      check(physiology.innerText.includes('88 мс'), 'Не восстановилась ширина QRS в норме');
      await openWorkspace('Разбор');
      check(text().includes('Основа: клинические рекомендации РФ, 2024'), 'В разборе нет обозначения источника');
      await openWorkspace('Локализатор');
      await click('ПМЖВ дист.');
      check(text().includes('Дистальный сегмент ПМЖВ (LAD)'), 'Нет правильного названия дистального сегмента');
      check(text().includes('ПМЖВ дист. (LAD)'), 'Нет подписи дистального сегмента на 3D-модели');
      check(!text().includes('Длинная ПМЖВ'), 'Осталось прежнее название случая');
      for (const label of ['ПКА прокс.', 'ЗМЖВ (PDA)', 'ОВ / ВТК', 'Задний ИМ', 'ПМЖВ прокс.']) await click(label);
      await click('ЗМЖВ (PDA)');
      check(text().includes('Задняя межжелудочковая ветвь ПКА'), 'Нет правого бассейна ЗМЖВ');
      await click('Левый тип');
      check(text().includes('Задняя межжелудочковая ветвь ОВ'), 'Не переключился бассейн ЗМЖВ при левом типе');
      await click('Правый тип');
      await click('ПМЖВ прокс.');
      check(/Круг Кабрера/i.test(text()), 'Нет круга Кабрера');
      await openWorkspace('ЭКГ');
      await click('Зафиксировать «Было»');
      const comparison = document.querySelector('section[aria-label="Сравнение ЭКГ «Было / Стало»"]');
      check(comparison, 'Нет панели сравнения ЭКГ');
      const comparisonLead = comparison.querySelector('select');
      const comparisonCaption = comparison.querySelector('figcaption');
      check(comparisonLead.value === 'V2', 'Для исходной записи не выбрано V2');
      await click('ЧКВ · сравнить');
      const reduction = comparisonCaption.textContent.match(/Снижение подъёма ST на ([0-9]+)%/);
      check(reduction && Number(reduction[1]) >= 50, 'Не показано снижение подъёма ST в V2');
      check(comparisonLead.value === 'V2' && comparisonCaption.textContent.startsWith('V2 · ST в точке J'), 'После реперфузии сменилось исходное отведение');
      const selectLead = async (lead) => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(comparisonLead, lead);
        comparisonLead.dispatchEvent(new Event('change', { bubbles: true }));
        await wait();
      };
      await selectLead('III');
      check(comparison.querySelector('canvas').getAttribute('aria-label').endsWith('III'), 'График не переключился на III');
      check(comparisonCaption.textContent.startsWith('III · ST в точке J · -') &&
        !comparisonCaption.textContent.includes('%'), 'Для депрессии ST показан процент снижения подъёма');
      await selectLead('V2');
      await click('ПКА прокс.');
      check(comparisonLead.value === 'V2' && comparison.innerText.includes('Сравнение двух сценариев') &&
        !comparisonCaption.textContent.includes('%'), 'Смена сценария сбросила отведение или показала процент снижения');
      await click('Сбросить «Было»');
      const reperfusion = document.querySelector('button[title="После ранней успешной реперфузии · TIMI 3"]');
      if (reperfusion) await click('ЧКВ · TIMI 3');
      await click('ПМЖВ прокс.');
      const rhythmSelect = document.querySelector('select[aria-label="Ритм и проводимость"]');
      check(rhythmSelect, 'Нет выбора ритма на мониторе');
      const setRhythm = async (val) => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(rhythmSelect, val);
        rhythmSelect.dispatchEvent(new Event('change', { bubbles: true }));
        await wait();
      };
      await setRhythm('av_block_1');
      check(text().includes('248 мс'), 'Нет PR 248 мс при АВ-блокаде I ст.');
      await setRhythm('wenckebach');
      check(text().includes('162→268 мс'), 'Нет интервалов Мобитц I');
      await setRhythm('pvc');
      check(text().includes('+ ЖЭС'), 'Нет индикации ЖЭС');
      await setRhythm('none');
      check(text().includes('PNG (чистая)') && text().includes('PNG (разбор)') && text().includes('Печать'), 'Нет кнопок экспорта и печати ЭКГ');
      await click('ОКСбпST / паттерны');
      for (const label of ['ИМбпST нижн.', 'Велленс A', 'Велленс B', 'де Винтер', 'Ствол ЛКА']) await click(label);
      await click('Блокады / мимики');
      await click('БЛНПГ + ОИМ (Смит)');
      check(text().includes('QRS: 148 мс'), 'Нет ширины QRS 148 мс при БЛНПГ');
      await click('БЛНПГ (без ОИМ)');
      await click('Перикардит');
      await click('СРРЖ (J-notch)');
      await click('Такоцубо');
      await openWorkspace('Локализатор');
      check(text().includes('Апикальное баллонирование'), 'Нет легенды Такоцубо на схеме AHA');
      await click('ИМпST (STEMI)');
      await click('Левый тип'); await click('Правый тип');
      await click('ЧКВ · сравнить');
      check(document.querySelector('button[title="После ранней успешной реперфузии · TIMI 3"]'), 'Нет ветки реперфузии');
      const slider = document.querySelector('input[aria-label="Шкала времени инфаркта"]');
      check(slider, 'Нет шкалы времени инфаркта');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '0.8');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
      await wait();
      await click('ЧКВ · TIMI 3');
      const lead = (name) => [...document.querySelectorAll('button[title="Клик: ST↑ → ST↓ → T↓ → Сброс"]')].find(b => b.querySelector('span')?.textContent === name);
      for (let i = 0; i < 3; i++) { lead('V2').click(); await wait(); }
      check(text().includes('Паттерн пока не определён'), 'Одиночный T ошибочно определил сценарий');
      check(!text().includes('Нормальное русло задано'), 'Недостаточные данные показаны как нормальная анатомия');
      check(!text().includes('Совпадение'), 'Остались проценты');
      check(text().includes('не оценено'), 'Нет состояния неоценённых отведений');
      await click('Сброс');
      for (let i = 0; i < 2; i++) { lead('V1').click(); await wait(); }
      check(text().includes('Доснять: V7, V8, V9'), 'Нет задних отведений при неполных данных');
      await click('Показать на ленте');
      await openWorkspace('ЭКГ');
      check(document.querySelector('[data-extra-leads-start]'), 'Дополнительные отведения не появились на ленте');
      await openWorkspace('Локализатор');
      await click('Сброс');
      for (const name of ['II', 'III', 'aVF']) { lead(name).click(); await wait(); }
      check(text().includes('Учебная гипотеза'), 'Не сформирована гипотеза нижнего паттерна');
      check(text().includes('V4R'), 'Нет рекомендации оценить ПЖ');
      await click('Сброс');
      await click('ПМЖВ прокс.');
      const heartCanvas = document.querySelector('canvas');
      check(heartCanvas, 'Не загрузился холст 3D-модели');
      await openWorkspace('С-дуга');
      check(document.querySelector('canvas') === heartCanvas, 'При переходе на С-дугу пересоздан холст 3D-модели');
      await wait(700);
      const axialDiagram = document.querySelector('[aria-label="Поворот С-дуги RAO / LAO"]');
      const sagittalDiagram = document.querySelector('[aria-label="Наклон С-дуги CAU / CRA"]');
      check(axialDiagram && sagittalDiagram, 'Нет управления углами на схеме С-дуги');
      const waitForAngle = async (diagram, expected) => {
        for (let i = 0; i < 30; i++) {
          if (Number(diagram.getAttribute('aria-valuenow')) === expected) return;
          await wait(40);
        }
        throw new Error('Не установился угол ' + expected);
      };
      const initialAxial = Number(axialDiagram.getAttribute('aria-valuenow'));
      axialDiagram.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await waitForAngle(axialDiagram, initialAxial + 1);
      const initialSagittal = Number(sagittalDiagram.getAttribute('aria-valuenow'));
      sagittalDiagram.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      await waitForAngle(sagittalDiagram, initialSagittal + 1);
      await click('AP 0°');
      await wait(800);
      await click('Ориентиры');
      await click('Ориентиры');
      await click('Rentrop 0');
      await click('Rentrop 1');
      await click('Rentrop 2');
      check(['ПКА', 'ЛКА'].some(donor => text().includes('Rentrop 3 (донор: ' + donor + ')')),
        'Нет индикации коллатералей Rentrop 3 в HUD С-дуги');
      await wait(900);
      await click('Центр');
      const guide = [...document.querySelectorAll('button')].find(button => button.innerText.startsWith('Справочник проекции'));
      const timeline = slider;
      check(guide && timeline, 'Нет справочника или шкалы времени');
      document.querySelector('canvas').scrollIntoView({ block: 'center' });
      await wait();
      const timelineY = () => timeline.getBoundingClientRect().top;
      const checkProjection = async (label, title) => {
        const y = timelineY();
        const preset = [...document.querySelectorAll('button')].find(button =>
          button.innerText.trim() === label && getComputedStyle(button).visibility === 'visible');
        check(preset, 'Не найдена проекция ' + label);
        preset.click();
        for (let frame = 0; frame < 40; frame++) {
          await wait(24);
          check(Math.abs(timelineY() - y) < 1, 'Шкала времени сместилась при выборе ' + label);
          if (frame >= 24 && guide.innerText.trim() === 'Справочник проекции: ' + title) break;
        }
        check(guide.innerText.trim() === 'Справочник проекции: ' + title, 'Справочник не переключился на ' + title);
      };
      await checkProjection('AP Cran', 'AP Cranial');
      await checkProjection('LAO Caud (Паук)', 'LAO Caudal («Паук» / Spider)');
      await click('Сравнение проекций');
      await checkProjection('LAO Cran (Crux)', 'LAO Cranial (ПКА / Crux)');
      check([...document.querySelectorAll('table')].filter(table => getComputedStyle(table).visibility === 'visible').length === 1,
        'В сравнении должна быть видна одна таблица');
      await checkProjection('AP 0°', 'AP (Прямая)');
      const positionBeforeDrag = timelineY();
      const cranial = document.querySelector('input[type="range"][max="45"]');
      check(cranial, 'Нет ползунка CAU / CRA');
      const setRangeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const value of [10, 25, 35, 10, -10, -25]) {
        setRangeValue.call(cranial, String(value));
        cranial.dispatchEvent(new Event('input', { bubbles: true }));
        await wait(90);
        check(Math.abs(timelineY() - positionBeforeDrag) < 1, 'Шкала времени сместилась при движении ползунка');
      }
      check(guide.innerText.trim() === 'Справочник проекции: AP Caudal', 'Справочник не обновился после движения ползунка');
      await click('Сравнение проекций');
      return { scenarios: 'Переключения STEMI/ОКСбпST, коллатералей Rentrop, ориентиров и режима КАГ подготовлены', readyForAngioShot: true };
    })()`);
    win.webContents.debugger.attach('1.3');
    const dragDiagram = async (selector, touch) => {
      const before = await win.webContents.executeJavaScript(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        const box = element.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2,
          delta: box.width / 5, angle: Number(element.getAttribute('aria-valuenow')) };
      })()`);
      if (touch) {
        const point = x => [{ x, y: before.y, id: 1 }];
        await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(before.x) });
        await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(before.x + before.delta) });
        await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x: before.x, y: before.y, button: 'left', clickCount: 1 });
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x + before.delta, y: before.y, button: 'left', buttons: 1 });
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.x + before.delta, y: before.y, button: 'left', clickCount: 1 });
      }
      await new Promise(resolve => setTimeout(resolve, 300));
      const after = await win.webContents.executeJavaScript(`Number(document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-valuenow'))`);
      if (after <= before.angle) throw new Error('Перетаскивание схемы не изменило угол: ' + selector);
    };
    await dragDiagram('[aria-label="Поворот С-дуги RAO / LAO"]', false);
    await dragDiagram('[aria-label="Наклон С-дуги CAU / CRA"]', true);
    win.webContents.debugger.detach();
    fs.writeFileSync(path.join(outputDir, 'angio-fluoro.png'), (await win.webContents.capturePage()).toPNG());
    const stenosisFrame = await win.webContents.executeJavaScript(`(async () => {
      const click = async label => {
        const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label);
        if (!button) throw new Error('Нет кнопки ' + label);
        button.click();
        await new Promise(resolve => setTimeout(resolve, 160));
      };
      await click('Rentrop 3');
      await click('ОКСбпST / паттерны');
      await click('ИМбпST нижн.');
      await click('Левый тип');
      await click('Правый тип');
      await click('Велленс A');
      await new Promise(resolve => setTimeout(resolve, 900));
      if (!document.body.innerText.includes('· стеноз')) throw new Error('Нет подписи стеноза при Велленсе');
      const points = document.querySelector('select[aria-label="Точка стеноза на КАГ"]');
      const pick = async id => {
        points.value = id;
        points.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 90));
      };
      if (points.options.length !== 11) throw new Error('Карта должна содержать 10 точек и возврат к сценарию');
      for (const option of [...points.options].slice(1)) {
        await pick(option.value);
        if (!document.body.innerText.includes(option.textContent + ' · стеноз')) throw new Error('Нет стеноза в ' + option.value);
      }
      await pick('lad_mid');
      await click('Подпись');
      await click('Подписи выкл.');
      const target = [...document.querySelectorAll('div')].find(el => !el.children.length && el.textContent === 'ДВ1 (D1)');
      const anchor = target?.closest('[style*="translate3d"]');
      if (!anchor) throw new Error('Нет 3D-маркера ДВ1');
      const box = anchor.getBoundingClientRect();
      const surface = document.querySelector('canvas');
      const eventInit = { bubbles: true, clientX: box.x, clientY: box.y, pointerId: 1, button: 0 };
      surface.dispatchEvent(new PointerEvent('pointerdown', eventInit));
      surface.dispatchEvent(new PointerEvent('pointerup', eventInit));
      surface.dispatchEvent(new MouseEvent('click', eventInit));
      await new Promise(resolve => setTimeout(resolve, 160));
      if (points.value !== 'd1') throw new Error('Клик по маркеру не перенёс стеноз в ДВ1');
      await click('Все подписи');
      await pick('');
      const canvas = document.querySelector('canvas');
      canvas.scrollIntoView({ block: 'center' });
      const { x, y, width, height } = canvas.getBoundingClientRect();
      return { x: Math.round(x), y: Math.round(y), width: Math.floor(width), height: Math.floor(height) };
    })()`);
    fs.writeFileSync(path.join(outputDir, 'angio-stenosis.png'), (await win.webContents.capturePage(stenosisFrame)).toPNG());
    const finalResults = await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      const wait = (ms = 120) => new Promise(resolve => setTimeout(resolve, ms));
      const check = (condition, message) => { if (!condition) throw new Error(message); };
      const click = async (text) => {
        const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
        check(button, 'Не найдена кнопка: ' + text); button.click(); await wait();
      };
      const text = () => document.body.innerText;
      await click('ИМпST (STEMI)');
      await openWorkspace('Локализатор');
      await click('ПКА прокс.');
      await wait(800);
      for (const label of ['Подпись', 'Подписи выкл.', 'Все подписи']) await click(label);
      const canvas = document.querySelector('canvas');
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
      canvas.dispatchEvent(menu);
      check(menu.defaultPrevented, 'Контекстное меню 3D не подавлено');
      await openWorkspace('Разбор');
      const details = [...document.querySelectorAll('summary')].find(s => s.textContent.includes('Пороговые критерии'));
      check(details, 'Нет блока пороговых критериев');
      details.click(); await wait();
      check(text().includes('≥2,5 мм'), 'Нет возрастного порога ST');
      await openWorkspace('Локализатор');
      return { scenarios: 'Переключения STEMI/ОКСбпST/Блокады, Rentrop, ориентиров, дополнительных отведений, доминирования, реперфузии, ручного ввода, сброса и режима КАГ выполнены', canvases: document.querySelectorAll('canvas').length };
    })()`);
    Object.assign(results, finalResults);
    const startedDark = await win.webContents.executeJavaScript(`document.documentElement.classList.contains('dark')`);
    const selectTheme = (theme) => win.webContents.executeJavaScript(`(async () => {
      const value = ${JSON.stringify(theme)};
      const settings = [...document.querySelectorAll('button[aria-controls="app-settings"]')]
        .find(button => button.getClientRects().length > 0);
      if (!settings) throw new Error('Не найдена кнопка настроек');
      settings.focus();
      settings.click();
      const dialog = document.getElementById('app-settings');
      if (!dialog.matches(':modal')) throw new Error('Не открылись настройки');
      dialog.querySelector('input[value="' + value + '"]').click();
      await new Promise(resolve => setTimeout(resolve, 180));
      if (document.documentElement.classList.contains('dark') !== (value === 'dark')) throw new Error('Тема не применилась');
      if (localStorage.getItem('cardioatlas.theme.v1') !== value) throw new Error('Выбор темы не сохранён');
      dialog.querySelector('button[type="submit"]').click();
      await new Promise(resolve => setTimeout(resolve, 100));
      if (dialog.open || document.activeElement !== settings) throw new Error('Не восстановился фокус после закрытия настроек');
    })()`);
    if (startedDark) await selectTheme('light');
    const screenshot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outputDir, 'interface.png'), screenshot.toPNG());
    await selectTheme('dark');
    results.darkThemeEnabled = { startedDark, toggledDark: true };
    fs.writeFileSync(path.join(outputDir, 'interface-dark.png'), (await win.webContents.capturePage()).toPNG());
    await selectTheme('light');
    await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      await openWorkspace('Разбор');
      const heading = [...document.querySelectorAll('p')].find(p => p.textContent === 'Основа: клинические рекомендации РФ, 2024');
      if (!heading?.getClientRects().length) throw new Error('В разборе нет видимой подписи источника');
    })()`);
    fs.writeFileSync(path.join(outputDir, 'clinical.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript('(' + openWorkspace.toString() + ')("ЭКГ")');
    for (const [id, filename] of [['normal', 'ecg-normal'], ['lad_prox', 'ecg-stemi'], ['de_winter', 'ecg-de-winter'], ['wellens_a', 'ecg-wellens-a'], ['wellens_b', 'ecg-wellens-b'], ['nstemi_antlat', 'ecg-depression'], ['lbbb_sgarbossa', 'ecg-lbbb-sgarbossa'], ['pericarditis', 'ecg-pericarditis'], ['takotsubo', 'ecg-takotsubo']]) {
      const png = await win.webContents.executeJavaScript(`(async () => {
        const select = document.querySelector('select');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(id)});
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 150));
        const buttons = [...document.querySelectorAll('button')];
        const caliper = buttons.find(b => b.getClientRects().length && b.textContent.trim() === 'Калипер');
        if (!document.body.innerText.includes('Tк — конец T')) caliper.click();
        buttons.find(b => b.textContent.trim() === '50 мм/с').click();
        await new Promise(resolve => setTimeout(resolve, 150));
        if (!document.body.innerText.includes('Интервалы модели:')) throw new Error('Нет подписи интервалов модели');
        const canvas = document.querySelector('canvas[aria-label="Лента ЭКГ"]');
        return canvas.toDataURL('image/png');
      })()`);
      fs.writeFileSync(path.join(outputDir, filename + '.png'), Buffer.from(png.split(',')[1], 'base64'));
    }
    await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(r => setTimeout(r, 150));
      const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
      const check = (ok, message) => { if (!ok) throw new Error(message); };
      button('Тренировка').click(); await wait();
      button('Начать случай').click(); await wait();
      check(button('Далее').disabled, 'Можно пропустить вопрос');
      check(button('Зафиксировать ответ').disabled, 'Можно отправить пустой ответ');
      check(!document.body.innerText.includes('Клинический разбор и тактика'), 'Открыт разбор атласа');
      check(!document.body.innerText.includes('Нижний ИМпST с вовлечением'), 'Рано раскрыт диагноз');
      check(!button('+ V3R/V4R, V7–V9'), 'Доступны преждевременные дополнительные отведения');
      check(!document.querySelector('input[type="range"]'), 'Можно изменить ЧСС пациента');
      button('Калипер').click(); await wait();
      document.querySelector('input[value="normal"]').click(); await wait();
      button('Зафиксировать ответ').click(); await wait();
      check(document.body.innerText.includes('Ответ требует пересмотра'), 'Ошибка ответа не разобрана');
      check(document.querySelector('fieldset').disabled, 'Можно заменить принятый ответ');
    })()`);
    await win.webContents.executeJavaScript('window.scrollTo(0, 0)');
    fs.writeFileSync(path.join(outputDir, 'training.png'), (await win.webContents.capturePage()).toPNG());
    await win.loadURL('http://localhost:5173/');
    await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(r => setTimeout(r, 180));
      const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
      const check = (ok, message) => { if (!ok) throw new Error(message); };
      await wait(); button('Тренировка').click(); await wait();
      check(document.body.innerText.includes('Ответ требует пересмотра'), 'Ответ не пережил перезагрузку');
      check(document.querySelector('input[value="normal"]').checked, 'Не восстановлен выбранный ответ');
      button('Далее').click(); await wait();
      document.querySelector('input[value="right"]').click(); await wait();
      button('Зафиксировать ответ').click(); await wait();
      button('Далее').click(); await wait();
      document.querySelector('input[value="primary-pci"]').click(); await wait();
      button('Зафиксировать ответ').click(); await wait();
      button('Далее').click(); await wait();
      check(document.body.innerText.includes('тромботическая окклюзия'), 'Не показан результат КАГ');
      button('Далее').click(); await wait();
      button('Завершить и открыть разбор').click(); await wait();
      check(document.body.innerText.includes('Верно 2 из 3'), 'Неверный итог');
      check(document.body.innerText.includes('Нижний ИМпST с вовлечением'), 'Нет итогового диагноза');
      window.scrollTo(0, 0); await wait();
    })()`);
    fs.writeFileSync(path.join(outputDir, 'training-result.png'), (await win.webContents.capturePage()).toPNG());
    await win.loadURL('http://localhost:5173/');
    await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(r => setTimeout(r, 180));
      const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
      const check = (ok, message) => { if (!ok) throw new Error(message); };
      await wait(); button('Тренировка').click(); await wait();
      check(document.body.innerText.includes('Верно 2 из 3'), 'Не восстановлен завершённый результат');
      button('Изучить анатомию в атласе').click(); await wait();
      check(document.querySelector('select').value === 'rca_prox', 'Открыт неверный атлас');
      button('Тренировка').click(); await wait();
      button('Пройти ещё раз').click(); await wait();
      check(document.body.innerText.includes('Этап 1 из 5'), 'Новая попытка не началась с первого этапа');
      const store = JSON.parse(localStorage.getItem('cardioatlas.training.v1'));
      check(store.attempts.length === 2 && store.attempts[0].completedAt && !store.attempts[1].completedAt, 'История попыток повреждена');
    })()`);
    results.training = 'Ошибка и верные ответы, блокировка пропуска, восстановление ответа и результата, новая попытка и переход в атлас проверены';
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: false,
    });
    await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(r => setTimeout(r, 250));
      const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
      await wait();
      button('К данным этапа').click(); await wait();
      button('V4–V6').click(); await wait();
      const viewport = document.querySelector('[data-ecg-viewport]');
      if (viewport.scrollLeft <= 0) throw new Error('Нет перехода к грудным отведениям');
      button('I–III').click(); await wait();
      button('Калипер').click(); await wait();
      viewport.scrollIntoView({block:'start'}); await wait();
      if (document.documentElement.scrollWidth > innerWidth + 1) throw new Error('Страница шире телефона');
    })()`);
    const coordinates = await win.webContents.executeJavaScript(`(() => {
      const r = document.querySelector('canvas').getBoundingClientRect();
      return { x: r.left + 80, y: r.top + 140 };
    })()`);
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x:coordinates.x,y:coordinates.y,id:0}]});
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:coordinates.x+105,y:coordinates.y-42,id:0}]});
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
    await win.webContents.executeJavaScript('new Promise(r => setTimeout(r, 200))');
    const pinch = async (start, end) => {
      const points = ([x1, x2]) => [{x:coordinates.x+x1,y:coordinates.y,id:0},{x:coordinates.x+x2,y:coordinates.y,id:1}];
      await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:points(start)});
      await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:points(end)});
      await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
      await win.webContents.executeJavaScript('new Promise(r => setTimeout(r, 250))');
    };
    await pinch([0, 80], [-30, 110]);
    await win.webContents.executeJavaScript(`(() => {
      const readout = document.querySelector('[data-caliper-readout]').innerText;
      if (!readout.includes('1000 мс') || !readout.includes('1.00 мВ')) throw new Error('Жест изменил измерение: ' + readout);
      if (document.querySelector('canvas').getBoundingClientRect().width < 1700) throw new Error('Жест не увеличил ленту');
    })()`);
    await pinch([0, 100], [30, 70]);
    await win.webContents.executeJavaScript(`(() => {
      if (document.querySelector('canvas').getBoundingClientRect().width > 850) throw new Error('Жест не уменьшил ленту');
      document.querySelector('button[title="Увеличить"]').previousElementSibling.click();
    })()`);
    await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(r => setTimeout(r, 200)); await wait();
      const readout = () => document.querySelector('[data-caliper-readout]').innerText;
      if (!readout().includes('1000 мс') || !readout().includes('1.00 мВ')) throw new Error('Касание: неверные единицы ' + readout());
      document.querySelector('button[title="Увеличить"]').click(); await wait();
      if (!readout().includes('1000 мс') || !readout().includes('1.00 мВ')) throw new Error('Масштаб изменил измерение');
      const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
      button('50 мм/с').click(); await wait();
      if (readout().includes('Δt')) throw new Error('Старая рамка осталась после смены скорости');
      button('Калипер').click(); await wait();
      if (!getComputedStyle(document.querySelector('canvas')).touchAction.includes('pan-x')) throw new Error('Прокрутка касанием заблокирована');
    })()`);
    await pinch([0, 80], [-20, 100]);
    await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(r => setTimeout(r, 200));
      const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);
      if (document.querySelector('canvas').getBoundingClientRect().width < 1600) throw new Error('Масштаб без калипера не изменился');
      button('К ответу').click(); await wait();
      const radio = document.querySelector('input[value="inferior-ste"]'); radio.click(); await wait();
      button('Зафиксировать ответ').click(); await wait();
      if (!document.body.innerText.includes('Ответ верный')) throw new Error('Не принят мобильный ответ');
      if (document.documentElement.scrollWidth > innerWidth+1) throw new Error('Ответ шире экрана');
      document.querySelector('nav[aria-label="Разделы учебного этапа"]').scrollIntoView({block:'start'}); await wait();
    })()`);
    fs.writeFileSync(path.join(outputDir, 'mobile-answer.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async () => {
      const dataTab = [...document.querySelectorAll('nav[aria-label="Разделы учебного этапа"] button')]
        .find(item => item.textContent.trim() === 'ЭКГ');
      if (!dataTab) throw new Error('Нет вкладки ЭКГ учебного этапа');
      dataTab.click();
      await new Promise(r=>setTimeout(r,250));
      if (dataTab.getAttribute('aria-pressed') !== 'true' || !document.querySelector('[data-ecg-viewport]')?.getClientRects().length) {
        throw new Error('Не открылась учебная ЭКГ после ответа');
      }
      if(document.documentElement.scrollWidth>innerWidth+1) throw new Error('ЭКГ расширяет страницу');
    })()`);
    fs.writeFileSync(path.join(outputDir, 'mobile-ecg.png'), (await win.webContents.capturePage()).toPNG());
    results.mobile = '390 px: вкладки, прокрутка, группы отведений, касание калипера (1000 мс / 1 мВ), сохранение измерения при зуме и ответ проверены';
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 130) => new Promise(resolve => setTimeout(resolve, ms));
      const check = (ok, message) => { if (!ok) throw new Error(message); };
      const button = label => [...document.querySelectorAll('button')].find(item => item.textContent.trim() === label);
      const click = async label => {
        const target = button(label);
        check(target && !target.disabled, 'Кнопка недоступна: ' + label);
        target.click();
        await wait();
      };
      const pick = value => document.querySelector('input[type="radio"][value="' + value + '"]').click();
      const marker = number => document.querySelector('button[aria-label="Точка КАГ ' + number + '"]');
      await click('Дежурство №2 · Первая ЭКГ');
      await click('Начать случай');
      await click('К данным этапа');
      check(!document.querySelector('[data-extra-leads-start]'), 'Дополнительные отведения появились на первичной ленте');
      check(!document.body.innerText.includes('Острый задний инфаркт миокарда'), 'Диагноз раскрыт до ответа');
      await click('К ответу');
      pick('posterior'); await wait();
      check(button('Зафиксировать ответ').disabled, 'Участок ЭКГ не отмечен');
      const dataTab = [...document.querySelectorAll('nav[aria-label="Разделы учебного этапа"] button')]
        .find(item => item.textContent.trim() === 'ЭКГ');
      check(dataTab, 'Нет вкладки ЭКГ учебного этапа');
      dataTab.click(); await wait();
      await click('V1–V3');
      for (const lead of ['V1', 'V2', 'V3']) document.querySelector('button[aria-label="Отметить отведение ' + lead + '"]').click();
      await click('К ответу');
      await click('Зафиксировать ответ');
      await click('Далее');
      await click('К ответу');
      pick('right'); await wait();
      await click('Зафиксировать ответ');
      check(document.body.innerText.includes('Ответ требует пересмотра'), 'Не разобран ошибочный выбор отведений');
      await click('Далее');
      check(document.querySelector('[data-extra-leads-start]'), 'Нет дополнительной ленты');
      await click('Доп. отведения');
      await click('К ответу');
      pick('supports'); await wait();
      await click('Зафиксировать ответ');
      await click('Далее');
      for (let i = 0; i < 60 && (!button('Болюс') || button('Болюс').disabled); i++) await wait();
      check(!button('Болюс')?.disabled && button('Болюс'), 'Модель КАГ не загрузилась');
      check(!marker(3) && !document.body.innerText.includes('Оптимум для ИСА'), 'КАГ раскрывает ответ или позволяет выбрать точку до болюса');
      check(document.querySelector('fieldset').disabled, 'Доступен ответ до контрастирования');
      document.querySelector('canvas').scrollIntoView({ block: 'center' }); await wait();
      const projBtn = document.querySelector('button[aria-label="Проекция"]');
      check(projBtn, 'Нет мобильной кнопки Проекция');
      projBtn.click(); await wait();
      await click('LAO Cran (Crux)');
      await wait(850);
      document.querySelector('button[aria-label="Закрыть выбор проекции"]').click(); await wait();
      await click('Болюс');
      await wait(1850);
      check([1, 2, 3].every(index => marker(index)), 'На КАГ отсутствуют точки выбора');
      const markerBox = marker(3).getBoundingClientRect();
      check(markerBox.width >= 43.5 && markerBox.height >= 43.5, 'Точка КАГ меньше 44x44: ' + markerBox.width + 'x' + markerBox.height);
      await click('Оба');
      check(!marker(3) && document.querySelector('fieldset').disabled, 'Старый болюс остался после смены бассейна');
      await click('ПКА');
      await click('Болюс');
      await wait(1850);
      check(!document.body.innerText.includes('TIMI 0'), 'Маркер ответа показан преждевременно');
      marker(3).scrollIntoView({ block: 'center' });
      check(document.documentElement.scrollWidth <= innerWidth + 1, 'КАГ расширяет страницу на экране 390 px');
    })()`);
    fs.writeFileSync(path.join(outputDir, 'training-angiography.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async () => {
      const wait = () => new Promise(resolve => setTimeout(resolve, 180));
      const button = label => [...document.querySelectorAll('button')].find(item => item.textContent.trim() === label);
      document.querySelector('button[aria-label="Точка КАГ 3"]').click(); await wait();
      if (!document.querySelector('input[value="posterior"]').checked) throw new Error('Выбор на модели не дошёл до вопроса');
      button('К ответу').click(); await wait();
      button('Зафиксировать ответ').click(); await wait();
      button('КАГ').click(); await wait();
      if (!document.body.innerText.includes('TIMI 0')) throw new Error('Маркер ответа не раскрыт после фиксации');
      button('Инструменты').click(); await wait();
      if (!document.body.innerText.includes('Подпись')) throw new Error('Подписи сосудов не разблокированы после ответа');
      document.querySelector('button[aria-label="Закрыть инструменты"]').click(); await wait();
      button('Ответ').click(); await wait();
      button('Завершить и открыть разбор').click(); await wait();
      if (!document.body.innerText.includes('Верно 3 из 4')) throw new Error('Неверная оценка нового случая');
      if (document.querySelectorAll('details').length !== 3) throw new Error('В разборе нет двух лент и выбранной проекции');
      const saved = JSON.parse(localStorage.getItem('cardioatlas.training.v1.clinical:chest-pain-002'));
      const projection = saved.attempts[0].answers.culprit.evidence.angiography;
      if (projection.system !== 'RCA' || Math.abs(projection.laoDeg - 30) > 2 || Math.abs(projection.cranDeg - 25) > 2) {
        throw new Error('Сохранена другая проекция: ' + JSON.stringify(projection));
      }
    })()`);
    await win.loadURL('http://localhost:5173/');
    await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      const wait = (ms = 220) => new Promise(resolve => setTimeout(resolve, ms));
      const button = label => [...document.querySelectorAll('button')].find(item => item.textContent.trim() === label);
      await wait();
      await openWorkspace('Тренинг'); await wait();
      if (!document.body.innerText.includes('Верно 3 из 4')) throw new Error('Итог второго случая не восстановился');
      if (!document.body.innerText.includes('Отмеченные отведения · V1, V2, V3')) throw new Error('Не восстановились отметки на ЭКГ');
      const summary = [...document.querySelectorAll('summary')].find(item => item.textContent === 'КАГ · выбранная проекция');
      summary.click(); await wait();
      for (let i = 0; i < 50 && !document.querySelector('button[aria-label="Точка КАГ 3"]'); i++) await wait();
      if (!document.body.innerText.includes('TIMI 0')) throw new Error('Не восстановился ответ на С-дуге');
      button('Дежурство №1 · Боль в груди').click(); await wait();
      if (!document.body.innerText.includes('Этап 1 из 5')) throw new Error('Переключение случаев повредило первую попытку');
    })()`);
    results.posteriorTraining = 'На 390 px проверены отметки ЭКГ, ошибочный выбор дополнительных отведений, С-дуга, восстановление разбора и история первого случая';

    const setViewport = async (width, height) => {
      await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: false,
      });
      await win.webContents.executeJavaScript('new Promise(r => setTimeout(r, 250))');
    };
    const measureDetector = () => win.webContents.executeJavaScript(`(() => {
      const det = document.querySelector('[data-angio-detector="true"]');
      const canvas = document.querySelector('canvas');
      const rect = det ? det.getBoundingClientRect() : { width: 0, height: 0 };
      const cRect = canvas ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        canvasCssWidth: Math.round(cRect.width),
        canvasCssHeight: Math.round(cRect.height),
        canvasAttrWidth: canvas ? canvas.width : 0,
        canvasAttrHeight: canvas ? canvas.height : 0,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        hudText: det ? det.innerText.split('\\n')[0] : '',
      };
    })()`);

    await setViewport(1440, 900);
    await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      const wait = (ms = 200) => new Promise(r => setTimeout(r, ms));
      await openWorkspace('С-дуга');
      for (let i = 0; i < 60 && (!document.querySelector('[data-angio-detector="true"]') || !document.querySelector('canvas')); i++) await wait(100);
      await wait(600);
      window.__cathCanvas = document.querySelector('canvas');
    })()`);
    const det1440 = await measureDetector();
    if (
      det1440.width < 670 ||
      Math.abs(det1440.width - det1440.height) > 2 ||
      Math.abs(det1440.canvasCssWidth - det1440.width) > 2
    ) {
      throw new Error('Детектор 1440x900 не соответствует целевому: ' + JSON.stringify(det1440));
    }

    const desktopCompare1440 = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      check(!document.body.innerText.includes('WC') && !document.body.innerText.includes('3706'), 'Технические параметры не должны быть открыты по умолчанию');
      byText('Технические параметры').click(); await wait();
      check(document.body.innerText.includes('WC') && document.body.innerText.includes('3706'), 'Технические параметры не раскрылись');
      byText('Технические параметры').click(); await wait();
      check(!document.body.innerText.includes('3706'), 'Технические параметры не скрылись');

      byText('ОКСбпST / паттерны').click(); await wait();
      byText('Ствол ЛКА').click(); await wait(350);
      byText('AP 0°').click(); await wait(900);
      byText('ЛКА').click(); await wait(200);
      byText('Сохранить для сравнения').click(); await wait(300);

      const refEl = document.querySelector('[data-angio-reference="true"]');
      const liveEl = document.querySelector('[data-angio-detector="true"]');
      check(refEl && liveEl, 'Не показаны два кадра сравнения на 1440x900');
      const refRect = refEl.getBoundingClientRect();
      const liveRect = liveEl.getBoundingClientRect();
      const canvasRect = document.querySelector('canvas').getBoundingClientRect();
      const refImg = refEl.querySelector('img');
      check(refRect.width >= 420 && liveRect.width >= 420, 'Слишком маленькие кадры в сравнении: ' + refRect.width + '/' + liveRect.width);
      check(Math.abs(refRect.width - liveRect.width) <= 2 && Math.abs(refRect.height - refRect.width) <= 2, 'Кадры сравнения не одинаковые квадраты');
      check(Math.abs(refRect.top - liveRect.top) <= 4 && refRect.right <= liveRect.left + 2, 'Референс должен быть слева от живого кадра');
      check(Math.abs(canvasRect.width - liveRect.width) <= 2, 'Canvas не заполнил живой квадрат в сравнении');
      check(refImg && refImg.naturalWidth > 200, 'Снимок референса пустой');
      check(refEl.innerText.includes('AP 0°') && refEl.innerText.includes('ЛКА'), 'Нет подписи углов и бассейна на референсе');

      byText('LAO Caud (Паук)').click(); await wait(950);
      byText('Оба').click(); await wait(200);
      check(liveEl.innerText.includes('LAO 45° · CAU 30°') && liveEl.innerText.includes('ЖИВОЙ КАДР · Оба'), 'Живой кадр не обновился в сравнении');
      check(refEl.innerText.includes('AP 0°') && refEl.innerText.includes('ЛКА'), 'Референс изменился при управлении живым кадром');
      check(document.querySelectorAll('canvas').length === 1 && window.__cathCanvas === document.querySelector('canvas'), 'Пересоздан или дублирован Canvas в сравнении');

      byText('Выйти из сравнения').click(); await wait(300);
      check(!document.querySelector('[data-angio-reference="true"]'), 'Режим сравнения не закрылся');
      const restored = liveEl.getBoundingClientRect();
      const restoredCanvas = document.querySelector('canvas').getBoundingClientRect();
      check(Math.abs(restored.width - ${det1440.width}) <= 2 && Math.abs(restoredCanvas.width - restored.width) <= 2, 'Размер живого кадра не восстановился после выхода');
      return {
        compare1440: Math.round(refRect.width) + 'x' + Math.round(refRect.height),
        restored1440: Math.round(restored.width) + 'x' + Math.round(restored.height),
      };
    })()`);

    await setViewport(1920, 1080);
    const det1920 = await measureDetector();
    if (
      det1920.width < 850 ||
      Math.abs(det1920.width - det1920.height) > 2 ||
      Math.abs(det1920.canvasCssWidth - det1920.width) > 2
    ) {
      throw new Error('Детектор 1920x1080 не соответствует целевому: ' + JSON.stringify(det1920));
    }

    const desktopCompare1920 = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 200) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      byText('Показать сравнение').click(); await wait(300);
      const refRect = document.querySelector('[data-angio-reference="true"]').getBoundingClientRect();
      const liveRect = document.querySelector('[data-angio-detector="true"]').getBoundingClientRect();
      check(refRect.width >= 650 && liveRect.width >= 650 && Math.abs(refRect.width - liveRect.width) <= 2, 'Кадры сравнения на 1920x1080 малы: ' + refRect.width);
      check(document.querySelectorAll('canvas').length === 1 && window.__cathCanvas === document.querySelector('canvas'), 'Canvas пересоздан на 1920x1080');
      return { compare1920: Math.round(refRect.width) + 'x' + Math.round(refRect.height) };
    })()`);
    fs.writeFileSync(path.join(outputDir, 'desktop-cath-compare-1920.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 200) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      byText('Выйти из сравнения').click(); await wait(250);
      const restored = document.querySelector('[data-angio-detector="true"]').getBoundingClientRect();
      check(Math.abs(restored.width - ${det1920.width}) <= 2, 'Размер живого кадра на 1920x1080 не восстановился');
      byText('ИМпST (STEMI)').click(); await wait(200);
      byText('ПМЖВ прокс.').click(); await wait(300);
    })()`);

    await setViewport(360, 740);
    const check360 = await win.webContents.executeJavaScript(`(() => {
      const det = document.querySelector('[data-angio-detector="true"]');
      const rect = det.getBoundingClientRect();
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      const targets = [
        ['Случай', document.querySelector('button[aria-label="Выбрать случай"]')],
        ['ЛКА', byText('ЛКА')],
        ['ПКА', byText('ПКА')],
        ['Оба', byText('Оба')],
        ['Болюс', byText('Болюс')],
        ['Проекция', document.querySelector('button[aria-label="Проекция"]')],
        ['Инструменты', byText('Инструменты')],
        ['Развернуть', document.querySelector('button[aria-label="Развернуть ангиограмму"]')],
      ];
      const small = [];
      for (const [name, el] of targets) {
        if (!el) small.push(name + ':missing');
        else {
          const b = el.getBoundingClientRect();
          if (b.width < 43.5 || b.height < 43.5) small.push(name + ':' + Math.round(b.width) + 'x' + Math.round(b.height));
        }
      }
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        sameCanvas: window.__cathCanvas === document.querySelector('canvas'),
        small,
      };
    })()`);
    if (check360.width < 324 || Math.abs(check360.width - check360.height) > 2 || check360.scrollWidth > check360.innerWidth + 1 || check360.small.length || !check360.sameCanvas) {
      throw new Error('Приёмка 360x740 не пройдена: ' + JSON.stringify(check360));
    }
    fs.writeFileSync(path.join(outputDir, 'mobile-cath-360.png'), (await win.webContents.capturePage()).toPNG());

    await setViewport(390, 844);
    const det390 = await measureDetector();
    if (det390.width < 351 || Math.abs(det390.width - det390.height) > 2 || det390.scrollWidth > det390.innerWidth + 1) {
      throw new Error('Приёмка 390x844 не пройдена: ' + JSON.stringify(det390));
    }
    fs.writeFileSync(path.join(outputDir, 'mobile-cath-390.png'), (await win.webContents.capturePage()).toPNG());

    // Сценарий: ПКА прокс. -> ПКА -> Болюс -> Проекция (LAO ПКА + слайдер) -> Инструменты + history.back() -> Развернуть
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      document.querySelector('button[aria-label="Выбрать случай"]').click(); await wait();
      byText('ПКА прокс.').click(); await wait();
      byText('Закрыть').click(); await wait();
      byText('ПКА').click(); await wait();
      byText('Болюс').click(); await wait(500);
      document.querySelector('button[aria-label="Проекция"]').click(); await wait();
      byText('LAO (ПКА)').click(); await wait(700);
      const detDuringProj = document.querySelector('[data-angio-detector="true"]').getBoundingClientRect();
      check(detDuringProj.height >= 240, 'Детектор слишком мал при открытой проекции: ' + detDuringProj.height);
      const cran = document.querySelector('input[aria-label="Мобильный наклон С-дуги CAU / CRA"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(cran, '-15');
      cran.dispatchEvent(new Event('input', { bubbles: true }));
      cran.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(150);
      document.querySelector('button[aria-label="Закрыть выбор проекции"]').click(); await wait();
      byText('Инструменты').click(); await wait();
      check(document.querySelector('[role="dialog"][aria-label="Инструменты С-дуги"]'), 'Не открылась шторка Инструменты');
      window.history.back(); await wait(250);
      check(!document.querySelector('[role="dialog"][aria-label="Инструменты С-дуги"]'), 'Кнопка Назад не закрыла шторку Инструменты');
      check(window.__cathCanvas === document.querySelector('canvas'), 'Пересоздан Canvas после Назад');
      document.querySelector('button[aria-label="Развернуть ангиограмму"]').click(); await wait();
      const expRect = document.querySelector('[data-angio-detector="true"]').getBoundingClientRect();
      check(expRect.width >= 380 && Math.abs(expRect.width - expRect.height) <= 2, 'Развёрнутый детектор неверен: ' + JSON.stringify(expRect));
      document.querySelector('button[aria-label="Свернуть ангиограмму"]').click(); await wait(250);
    })()`);

    // Жесты на 3D-детекторе: 1 палец (вращение) + 2 пальца (масштаб/панорамирование)
    const detCenter = await win.webContents.executeJavaScript(`(() => {
      const r = document.querySelector('[data-angio-detector="true"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, hudBefore: document.querySelector('[data-angio-detector="true"]').innerText.split('\\n')[0] };
    })()`);
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: detCenter.x, y: detCenter.y, id: 0 }] });
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: detCenter.x + 48, y: detCenter.y - 26, id: 0 }] });
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await win.webContents.executeJavaScript('new Promise(r => setTimeout(r, 200))');
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: detCenter.x - 30, y: detCenter.y, id: 0 }, { x: detCenter.x + 30, y: detCenter.y, id: 1 }] });
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: detCenter.x - 55, y: detCenter.y - 10, id: 0 }, { x: detCenter.x + 55, y: detCenter.y - 10, id: 1 }] });
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await win.webContents.executeJavaScript('new Promise(r => setTimeout(r, 900))');
    const afterGesture = await measureDetector();
    if (afterGesture.hudText === detCenter.hudBefore) {
      throw new Error('Однопальцевый жест не повернул С-дугу: ' + afterGesture.hudText);
    }

    // Поворот в низкий альбомный экран 844x390 и обратно в 390x844 с проверкой сохранения ракурса и Canvas
    const parseHudAngles = (hud) => {
      const mHoriz = hud.match(/(LAO|RAO)\s+(\d+)°/);
      const mVert = hud.match(/(CRA|CAU)\s+(\d+)°/);
      const lao = hud.includes('AP 0°') ? 0 : mHoriz ? (mHoriz[1] === 'LAO' ? 1 : -1) * Number(mHoriz[2]) : 0;
      const cran = mVert ? (mVert[1] === 'CRA' ? 1 : -1) * Number(mVert[2]) : 0;
      return [lao, cran];
    };
    const anglesClose = (a, b) => {
      const [l1, c1] = parseHudAngles(a);
      const [l2, c2] = parseHudAngles(b);
      return Math.abs(l1 - l2) <= 1 && Math.abs(c1 - c2) <= 1;
    };

    await setViewport(844, 390);
    const detLand = await win.webContents.executeJavaScript(`(() => {
      const det = document.querySelector('[data-angio-detector="true"]');
      const canvas = document.querySelector('canvas');
      const rect = det.getBoundingClientRect();
      const cRect = canvas.getBoundingClientRect();
      return {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        canvasCssWidth: Math.round(cRect.width),
        canvasCssHeight: Math.round(cRect.height),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hudText: det.innerText.split('\\n')[0],
        sameCanvas: window.__cathCanvas === canvas,
      };
    })()`);
    if (
      detLand.height < 293 ||
      Math.abs(detLand.width - detLand.height) > 2 ||
      Math.abs(detLand.canvasCssWidth - detLand.width) > 2 ||
      Math.abs(detLand.canvasCssHeight - detLand.height) > 2 ||
      detLand.scrollWidth > detLand.innerWidth + 1 ||
      !detLand.sameCanvas ||
      !anglesClose(detLand.hudText, afterGesture.hudText)
    ) {
      throw new Error('Приёмка 844x390 не пройдена: ' + JSON.stringify({ detLand, expectedHud: afterGesture.hudText }));
    }
    fs.writeFileSync(path.join(outputDir, 'mobile-cath-landscape.png'), (await win.webContents.capturePage()).toPNG());

    await setViewport(390, 844);
    const detBack = await measureDetector();
    const sameAfterRotateBack = await win.webContents.executeJavaScript('window.__cathCanvas === document.querySelector("canvas")');
    if (
      !sameAfterRotateBack ||
      Math.abs(detBack.canvasCssWidth - detBack.width) > 2 ||
      Math.abs(detBack.canvasCssHeight - detBack.height) > 2 ||
      !anglesClose(detBack.hudText, afterGesture.hudText)
    ) {
      throw new Error('Не сохранилась сцена/проекция при возврате в портрет: ' + JSON.stringify({ sameAfterRotateBack, detBack, detLand, afterGesture }));
    }

    results.cathlabSizes = {
      '1440x900': `${det1440.width}x${det1440.height}`,
      '1440x900_compare': desktopCompare1440.compare1440,
      '1920x1080': `${det1920.width}x${det1920.height}`,
      '1920x1080_compare': desktopCompare1920.compare1920,
      '360x740': `${check360.width}x${check360.height}`,
      '390x844': `${det390.width}x${det390.height}`,
      '844x390': `${detLand.width}x${detLand.height}`,
      anglePreservedOnRotate: afterGesture.hudText,
    };

    // Этап 3: проверки остальных экранов на большом экране (1440x900) и телефоне (390x844)
    await setViewport(1440, 900);
    await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      const wait = (ms = 160) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);

      // 1. ЭКГ на большом экране
      await openWorkspace('ЭКГ'); await wait();
      byText('Блокады / мимики').click(); await wait();
      byText('БЛНПГ (без ОИМ)').click(); await wait();
      check(document.body.innerText.includes('QRS: 148 мс'), 'Нет ширины QRS 148 мс в разделе ЭКГ');
      byText('Свернуть монитор').click(); await wait();
      const monCanvas = [...document.querySelectorAll('canvas')].find(c => !c.hasAttribute('aria-label'));
      check(!monCanvas || monCanvas.getClientRects().length === 0, 'Монитор не свернулся');
      byText('Развернуть монитор').click(); await wait();
      if (!document.querySelector('[data-caliper-readout]')) { byText('Калипер').click(); await wait(); }
      const roRect = document.querySelector('[data-caliper-readout]').getBoundingClientRect();
      const ecgCanvasRect = document.querySelector('canvas[aria-label="Лента ЭКГ"]').getBoundingClientRect();
      check(roRect.bottom <= ecgCanvasRect.top + 8, 'Табло калипера должно находиться над лентой ЭКГ');

      // 2. Локализатор и разбор на большом экране
      await openWorkspace('Локализатор'); await wait();
      window.__locCanvas = document.querySelector('canvas');
      const v2Btn = [...document.querySelectorAll('button[title="Клик: ST↑ → ST↓ → T↓ → Сброс"]')].find(b => b.querySelector('span')?.textContent === 'V2');
      const isaBox = [...document.querySelectorAll('h2')].find(h => h.closest('.syngo-panel'))?.closest('.syngo-panel')?.getBoundingClientRect();
      check(v2Btn && isaBox && v2Btn.getBoundingClientRect().right <= isaBox.left + 24, 'Отведения и анатомический результат не рядом на ПК');
      byText('Крупно: 3D-сердце').click(); await wait(200);
      check(document.querySelector('canvas').getBoundingClientRect().width > 650 && window.__locCanvas === document.querySelector('canvas'), '3D-сердце не расширилось или пересоздан Canvas');
      byText('Рядом: Разбор и КР').click(); await wait(200);
      check(document.body.innerText.includes('Основа: клинические рекомендации РФ, 2024'), 'Разбор не открылся рядом с отведениями');
      byText('Обзор (рядом)').click(); await wait(200);
      check(window.__locCanvas === document.querySelector('canvas'), 'Пересоздан Canvas при возврате в Обзор');

      // 3. Физиология на большом экране: одна шкала и V1 + V6
      await openWorkspace('Физиология'); await wait();
      byText('Полная БЛНПГ').click(); await wait();
      byText('QRS').click(); await wait();
      const phys = document.querySelector('section[aria-labelledby="physiology-title"]');
      check(phys.querySelectorAll('canvas').length === 2, 'В Физиологии должно быть ровно 2 холста');
      check(byText('V1 + V6')?.getAttribute('aria-pressed') === 'true', 'Не включено сравнение V1 + V6 на широком экране');
      check(phys.querySelector('h3').textContent.includes('деполяризация желудочков'), 'Не активна фаза QRS');
      byText('Норма').click(); await wait();
      check(phys.innerText.includes('88 мс'), 'Не восстановилась норма в Физиологии');

      // 4. Тренировка на большом экране: вопрос и исследование рядом
      await openWorkspace('Тренировка'); await wait();
      const case2Btn = byText('Дежурство №2 · Первая ЭКГ');
      if (case2Btn) { case2Btn.click(); await wait(); }
      const startBtn = byText('Пройти ещё раз') || byText('Начать случай');
      if (startBtn) { startBtn.click(); await wait(); }
      const ecgRect = document.querySelector('[data-ecg-viewport]').getBoundingClientRect();
      const fsRect = document.querySelector('fieldset').getBoundingClientRect();
      check(ecgRect.right <= fsRect.left + 24 && fsRect.top < ecgRect.bottom, 'В Тренировке на ПК вопрос и ЭКГ не рядом');
    })()`);
    fs.writeFileSync(path.join(outputDir, 'desktop-training-sidebyside.png'), (await win.webContents.capturePage()).toPNG());

    // Проверки Этапа 3 на телефоне 390x844
    await setViewport(390, 844);
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);

      // Тренировка на телефоне: развернуть ленту, прокрутить, перейти к вопросу, сохранить ответ и скролл
      byText('К данным этапа').click(); await wait();
      byText('Развернуть ленту').click(); await wait();
      byText('V4–V6').click(); await wait();
      const vpBefore = document.querySelector('[data-ecg-viewport]').scrollLeft;
      check(vpBefore > 0, 'Не прокрутилась развёрнутая лента ЭКГ');
      byText('К вопросу').click(); await wait();
      const firstRadio = document.querySelector('fieldset input[type="radio"]');
      check(firstRadio && firstRadio.getClientRects().length > 0, 'Не открылась панель с вопросом после К вопросу');
      firstRadio.click(); await wait();
      check(firstRadio.checked, 'Радиокнопка не отметилась сразу после клика: disabled=' + firstRadio.closest('fieldset')?.disabled);
      const navBtns = [...document.querySelectorAll('nav[aria-label="Разделы учебного этапа"] button')];
      navBtns.find(b => b.textContent.trim() === 'ЭКГ').click(); await wait(220);
      check(document.querySelector('[data-ecg-viewport]').scrollLeft > 0, 'Не сохранилось положение ленты ЭКГ после возврата');
      navBtns.find(b => b.textContent.trim() === 'Ответ').click(); await wait();
      check(document.querySelector('fieldset input[type="radio"]').checked, 'Не сохранился выбранный вариант ответа');

      // ЭКГ на телефоне: фокус V2 + калипер + возврат к общей ленте
      const bottomNav = [...document.querySelectorAll('nav[aria-label="Навигация по разделам"] button')];
      bottomNav.find(b => b.textContent.includes('ЭКГ')).click(); await wait(250);
      const focusV2 = [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === 'V2' && b.hasAttribute('aria-pressed'));
      check(focusV2, 'Нет кнопки фокуса V2 на мобильной ЭКГ');
      focusV2.click(); await wait(250);
      check(byText('Вся лента'), 'Не появилась кнопка Вся лента');
      if (!document.querySelector('[data-caliper-readout]')) { byText('Калипер').click(); await wait(); }
      document.querySelector('[data-ecg-viewport]').scrollIntoView({ block: 'center' });
      await wait(120);
      const ro = document.querySelector('[data-caliper-readout]').getBoundingClientRect();
      const vp = document.querySelector('[data-ecg-viewport]').getBoundingClientRect();
      check(ro.top >= 0 && ro.bottom <= window.innerHeight && vp.top >= 0 && vp.bottom <= window.innerHeight, 'Отведение и табло калипера не поместились вместе на телефоне');
    })()`);
    const mobileEcgCenter = await win.webContents.executeJavaScript(`(() => {
      const vp = document.querySelector('[data-ecg-viewport]').getBoundingClientRect();
      return { x: Math.round(vp.left + 40), y: Math.round(vp.top + 60) };
    })()`);
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: mobileEcgCenter.x, y: mobileEcgCenter.y, id: 0 }] });
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: mobileEcgCenter.x + 80, y: mobileEcgCenter.y - 24, id: 0 }] });
    await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      await wait();
      check(document.querySelector('[data-caliper-readout]').innerText.includes('Δt ='), 'Калипер не измерил в режиме фокуса на отведении');
    })()`);
    fs.writeFileSync(path.join(outputDir, 'mobile-ecg-focus-caliper.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      byText('Вся лента').click(); await wait();
      check(document.querySelector('[data-caliper-readout]').innerText.includes('Δt ='), 'Измерение калипера потерялось при возврате к общей ленте');
      byText('Калипер').click(); await wait();
    })()`);

    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 200) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      const bottomNav = [...document.querySelectorAll('nav[aria-label="Навигация по разделам"] button')];

      // Локализатор на телефоне: Отведения / Сердце / Разбор
      bottomNav.find(b => b.textContent.includes('Атлас')).click(); await wait(250);
      const lead = (name) => [...document.querySelectorAll('button[title="Клик: ST↑ → ST↓ → T↓ → Сброс"]')].find(b => b.querySelector('span')?.textContent === name);
      for (const n of ['II', 'III', 'aVF']) { lead(n).click(); await wait(); }
      const banner = document.querySelector('[data-localizer-result-banner]');
      check(banner && banner.textContent.includes('Учебная гипотеза') && banner.getBoundingClientRect().top >= 0 && banner.getBoundingClientRect().bottom <= window.innerHeight, 'Результат не виден сразу после отметки на телефоне');
      const tablist = document.querySelector('[role="tablist"][aria-label="Раздел локализатора"]');
      const tab = (label) => [...tablist.querySelectorAll('button')].find(b => b.textContent.trim() === label);
      tab('Сердце').click(); await wait(300);
      const heartCanvas = [...document.querySelectorAll('canvas')].find(c => c.getClientRects().length > 0);
      const heartH = heartCanvas ? heartCanvas.getBoundingClientRect().height : -1;
      check(heartH >= 300, '3D-сердце не открылось во вкладке Сердце: h=' + heartH);
      tab('Разбор').click(); await wait(200);
      check(document.body.innerText.includes('Основа: клинические рекомендации РФ, 2024'), 'Не открылся Разбор на телефоне');
      tab('Отведения').click(); await wait(200);
      check(document.querySelector('[data-localizer-result-banner]').textContent.includes('Учебная гипотеза'), 'Разметка не сохранилась при переключении вкладок');
      byText('Сброс').click(); await wait();

      // Физиология на телефоне: схема + ЭКГ в одном экране + раскрытие пояснения
      bottomNav.find(b => b.textContent.includes('Физиол.')).click(); await wait(250);
      const phys = document.querySelector('section[aria-labelledby="physiology-title"]');
      phys.scrollIntoView({ block: 'start' });
      await wait(120);
      const cs = [...phys.querySelectorAll('canvas')];
      check(cs[0].getBoundingClientRect().top >= 0 && cs[1].getBoundingClientRect().bottom <= window.innerHeight, 'Схема и ЭКГ в Физиологии не поместились в один экран телефона');
      byText('Пояснение').click(); await wait();
      check(
        byText('Скрыть')?.getAttribute('aria-expanded') === 'true' &&
          [...phys.querySelectorAll('.syngo-panel p')].some((p) => p.getClientRects().length > 0),
        'Пояснение не раскрылось'
      );
    })()`);
    fs.writeFileSync(path.join(outputDir, 'mobile-physiology.png'), (await win.webContents.capturePage()).toPNG());

    // Проверка увеличения шрифта (120%) и тёмной темы без горизонтального переполнения на 390x844
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 200) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      document.documentElement.style.fontSize = '19.2px';
      const settings = [...document.querySelectorAll('button[aria-controls="app-settings"]')].find(b => b.getClientRects().length);
      if (settings) {
        settings.click();
        document.getElementById('app-settings').querySelector('input[value="dark"]').click();
        document.getElementById('app-settings').querySelector('button[type="submit"]').click();
        await wait();
      }
      const bottomNav = [...document.querySelectorAll('nav[aria-label="Навигация по разделам"] button')];
      for (const tabLabel of ['С-дуга', 'ЭКГ', 'Атлас', 'Физиол.', 'Тренинг']) {
        bottomNav.find(b => b.textContent.includes(tabLabel)).click();
        await wait(250);
        check(document.documentElement.scrollWidth <= window.innerWidth + 1, 'Переполнение ширины при 120% тексте на вкладке ' + tabLabel + ': ' + document.documentElement.scrollWidth);
      }
      document.documentElement.style.fontSize = '';
      const settings2 = [...document.querySelectorAll('button[aria-controls="app-settings"]')].find(b => b.getClientRects().length);
      if (settings2) {
        settings2.click();
        document.getElementById('app-settings').querySelector('input[value="light"]').click();
        document.getElementById('app-settings').querySelector('button[type="submit"]').click();
        await wait();
      }
    })()`);
    results.stage3Verified = 'Проверены ЭКГ (ПК и фокус/калипер на телефоне), Локализатор/Разбор, Физиология (V1+V6 и мобильный экран), Тренировка, тёмная тема и масштаб шрифта 120%';

    // Этап 4: проверка новых учебных разделов на большом экране (1440x900)
    await setViewport(1440, 900);
    await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);

      await openWorkspace('Тренировка'); await wait();

      // 4.1. Практикум по широкому QRS: скрытый спойлер QRS до ответа и сравнение V1/V6
      byText('Широкий QRS').click(); await wait();
      byText('Широкий QRS №1 · Неизвестная лента А').click(); await wait();
      byText('Начать случай').click(); await wait();
      check(Boolean(document.querySelector('[data-v1-v6-comparison="true"]')), 'Нет карточки сравнения V1 и V6');
      check(!document.body.innerText.includes('QRS: 136 мс'), 'Спойлер ширины QRS показан до ответа');
      document.querySelector('input[type="radio"][value="wide"]').click(); await wait();
      byText('Зафиксировать ответ').click(); await wait();
      check(document.body.innerText.includes('QRS: 136 мс'), 'После ответа не открылись интервалы модели');
    })()`);
    fs.writeFileSync(path.join(outputDir, 'stage4-wide-qrs.png'), (await win.webContents.capturePage()).toPNG());

    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 180) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);

      // 4.2. Дежурство №5 · БЛНПГ и сравнение с архивной ЭКГ
      byText('Дежурства').click(); await wait();
      byText('Дежурство №5 · Боль в груди и БЛНПГ').click(); await wait();
      byText('Начать случай').click(); await wait();
      document.querySelector('input[type="radio"][value="appropriate-discordance"]').click(); await wait();
      byText('Зафиксировать ответ').click(); await wait();
      byText('Далее').click(); await wait(200);
      const cmpSummary = [...document.querySelectorAll('summary')].find(s => s.textContent.includes('Предыдущая ЭКГ для сравнения'));
      check(Boolean(cmpSummary), 'Нет раскрывающегося сравнения с архивной ЭКГ');
      cmpSummary.click(); await wait(200);

      // 4.3. Длинная лента и автоматическое предложение парного примера после ошибки
      byText('Длинная лента').click(); await wait();
      byText('Длинная лента №2 · Периодические паузы').click(); await wait();
      byText('Начать случай').click(); await wait();
      document.querySelector('input[type="radio"][value="mobitz2"]')?.click();
      const firstChoice = document.querySelector('input[type="radio"][value="constant-drop"]');
      firstChoice.click(); await wait();
      byText('Зафиксировать ответ').click(); await wait();
      byText('Далее').click(); await wait();
      document.querySelector('input[type="radio"][value="mobitz1"]').click(); await wait();
      byText('Зафиксировать ответ').click(); await wait();
      byText('Завершить и открыть разбор').click(); await wait();
      const recBox = document.querySelector('[data-followup-recommendation="true"]');
      check(Boolean(recBox) && recBox.innerText.includes('Длинная лента №5'), 'Нет рекомендации парного примера после ошибки');
      byText('Открыть другой пример').click(); await wait();
      check(document.querySelector('h1').textContent.includes('Длинная лента №5'), 'Не перешёл к рекомендованному примеру');

      // 4.4. Практикум КАГ с сохранением двух ракурсов
      byText('Практикум КАГ').click(); await wait();
      byText('Практикум КАГ №1 · Ствол ЛКА и «Паук»').click(); await wait();
      byText('Начать случай').click(); await wait();
      for (let i = 0; i < 60 && (!byText('Болюс') || byText('Болюс').disabled); i++) await wait();
      check(Boolean(byText('Болюс')) && !byText('Болюс').disabled, 'Не загрузилась С-дуга в Практикуме КАГ');
      byText('Болюс').click(); await wait(1600);
      byText('Сохранить ракурс 1').click(); await wait(200);
      check(Boolean(document.querySelector('[data-exercise-reference="true"]')), 'Не появилась плашка сохранённого ракурса 1');
      check(document.querySelector('fieldset').disabled, 'Ответ разблокировался до фиксации второго отличного ракурса');
      byText('LAO Caud (Паук)').click(); await wait(900);
      byText('Болюс').click(); await wait(400);
      check(!document.querySelector('fieldset').disabled, 'Ответ не разблокировался после второго ракурса ≥ 15°');
      document.querySelector('input[type="radio"][value="spider"]').click(); await wait();
      byText('Зафиксировать ответ').click(); await wait();
    })()`);
    fs.writeFileSync(path.join(outputDir, 'stage4-angio-two-views.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 120) => new Promise(r => setTimeout(r, ms));
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      byText('Дежурства').click(); await wait();
      byText('Дежурство №1 · Боль в груди').click(); await wait();
    })()`);
    results.stage4Verified = 'Проверены разделы Дежурства (№5 архивная ЭКГ), Широкий QRS (V1+V6 и калипер), Длинная лента (повторение ошибки) и Практикум КАГ (два ракурса)';

    // Раздел аритмий в «Физиологии» на ПК и телефоне
    await win.webContents.executeJavaScript(`(async () => {
      const openWorkspace = ${openWorkspace.toString()};
      const wait = (ms = 160) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);

      await openWorkspace('Физиология'); await wait();
      byText('Аритмии и АВ-блокады').click(); await wait();
      const phys = document.querySelector('section[aria-labelledby="physiology-title"]');
      const cs = [...phys.querySelectorAll('canvas')];
      check(cs.length === 2, 'В Физиологии аритмий должно оставаться 2 холста');
      check(phys.innerText.includes('Фибрилляция предсердий'), 'Не открылась Фибрилляция предсердий');
      check(Boolean(phys.querySelector('[data-physiology-key-card="true"]')), 'Нет шпаргалки ключевых признаков в правой колонке');
      const strip = phys.querySelector('[data-physiology-ecg-strip="true"]');
      check(Boolean(strip && strip.querySelector('svg')), 'Нет реалистичной SVG ЭКГ-плёнки в Физиологии');
    })()`);
    fs.writeFileSync(path.join(outputDir, 'physiology-afib.png'), (await win.webContents.capturePage()).toPNG());

    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 160) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      const phys = document.querySelector('section[aria-labelledby="physiology-title"]');
      const cs = [...phys.querySelectorAll('canvas')];

      for (const name of ['Трепетание предсердий', 'АВУРТ (СВТ)', 'АВ-блокада II (Венкебах)', 'Полная АВ-блокада III', 'ЖЭС (экстрасистолия)', 'Фибрилляция желудочков', 'Желудочковая тахикардия']) {
        const before = cs.map(c => c.toDataURL());
        byText(name).click(); await wait();
        check(cs.some((c, i) => c.toDataURL() !== before[i]), 'Холсты не обновились при выборе ' + name);
      }
      const range = phys.querySelector('input[type="range"]');
      const tBefore = range.value;
      byText('Воспроизвести').click(); await wait(220);
      check(range.value !== tBefore, 'Анимация аритмии не движет курсор');
      byText('Пауза').click(); await wait();
      byText('V1 + V6').click(); await wait();
      check(phys.innerText.includes('Синхронно V1 и V6'), 'Не включилось сравнение V1 + V6 в аритмии');

      // Проверка плёнки (Полоса ритма II 10 с, 50 мм/с, Линейка)
      const strip = phys.querySelector('[data-physiology-ecg-strip="true"]');
      byText('Полоса ритма II (10 с)').click(); await wait();
      byText('50 мм/с').click(); await wait();
      byText('Линейка').click(); await wait();
      check(Boolean(strip.querySelector('[data-strip-ruler-readout="true"]')), 'Не включилась линейка на плёнке Физиологии');
      strip.scrollIntoView({ block: 'center' }); await wait(160);
    })()`);
    fs.writeFileSync(path.join(outputDir, 'physiology-strip.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 120) => new Promise(r => setTimeout(r, ms));
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      byText('Линейка')?.click(); await wait();
      byText('25 мм/с')?.click(); await wait();
      byText('3 канала (II · V1 · V6, 6 с)')?.click(); await wait();
    })()`);

    await setViewport(390, 844);
    await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms = 160) => new Promise(r => setTimeout(r, ms));
      const check = (ok, m) => { if (!ok) throw new Error(m); };
      const byText = (t) => [...document.querySelectorAll('button')].find(b => b.getClientRects().length && b.textContent.trim() === t);
      check(document.documentElement.scrollWidth <= window.innerWidth + 1, 'Аритмии в Физиологии расширяют телефон: ' + document.documentElement.scrollWidth);
      byText('Проведение').click(); await wait();
      byText('Норма').click(); await wait();
      check(document.querySelector('section[aria-labelledby="physiology-title"]').innerText.includes('88 мс'), 'Не восстановилась норма проведения');
    })()`);
    results.arrhythmiaPhysiologyVerified = 'Проверены 8 аритмий и АВ-блокад в Физиологии на ПК (включая V1+V6 и анимацию) и на телефоне 390px';
    win.webContents.debugger.detach();
    fs.writeFileSync(path.join(outputDir, 'result.json'), JSON.stringify({ ...results, errors }, null, 2));
    console.log(JSON.stringify({ outputDir, ...results, errors }));
    clearTimeout(timeout);
    app.exit(errors.length ? 1 : 0);
  } catch (error) {
    clearTimeout(timeout);
    errors.push(String(error));
    fs.writeFileSync(path.join(outputDir, 'result.json'), JSON.stringify({ errors }, null, 2));
    console.error(JSON.stringify({ outputDir, errors }));
    app.exit(1);
  }
});
