# pi-context-footer

Расширение для [pi coding agent](https://github.com/earendil-works/pi-coding-agent), заменяющее нижний футер.

Отличие от встроенного футера: контекст показывается как **токены + процент в скобках**:

```
D:/OpenSTIK (main)
↑1.2k ↓345 R90k W500 CH98.1% 99k/1.0M (9.9%)      qwen4-35b-a3b-ud-iq4_xs • high
```

вместо `9.9%/1.0M`.

Возможности:

- Контекст в формате `89k/1.0M (8.9%)` — компактные токены и процент
- Цветовые пороги как встроенного футера: >70% жёлтый, >90% красный
- Git-ветка рядом с рабочей директорией
- Статистика токенов сессии: `↑input ↓output R cacheRead W cacheWrite CH cacheHit%`
- Стоимость сессии
- Справа модель и уровень размышлений
- Статусы расширений (`ctx.ui.setStatus`)

## Установка

Скопируйте `context-footer.ts` в `~/.pi/agent/extensions/` и выполните `/reload`
(или перезапустите pi).

```bash
mkdir -p ~/.pi/agent/extensions
cp context-footer.ts ~/.pi/agent/extensions/
```

Встроенный футер при этом полностью заменяется; чтобы вернуть его, удалите файл
и выполните `/reload`.

## Лицензия

MIT