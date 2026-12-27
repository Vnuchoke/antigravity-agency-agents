# Agency Agents для Antigravity

**Язык:** [English](README.md) · **Русский**

Плагин для Google Antigravity, который упаковывает выбранные роли из [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) в **нативные сабагенты Antigravity** (`agents/*.md`) — без раздувания контекста от установки всех 284 ролей как скиллов — с кроссплатформенным CLI-скриптом синхронизации (без зависимостей) и слэш-командой `/agency-sync`.

## Возможности

- **Боковая панель Agency Agents (`aux_pane` MCP App):**
  - Просмотр активных сабагентов и переключение профиля `audit` / `full` в один клик
  - Поиск и фильтрация по всем 18 дивизионам и 284 ролям каталога с добавлением и удалением в один клик
  - Кнопки **Синхронизация** (`↻`) и **Обновление каталога** (`↓`) прямо в шапке (или **Скачать каталог** при первом запуске)
  - Кнопка **+ В чат** для прикрепления сабагента к следующему сообщению и **📄** для просмотра сгенерированного `.md`-промпта в боковой панели
  - Поддержка светлой/тёмной темы Antigravity и автоопределение языка интерфейса (`ru` / `en`) по локали хоста
- **Нативные сабагенты Antigravity (а не 284 скилла):** в контекст основного агента попадают только короткие `name` и `description`, а полные инструкции загружаются внутри делегированного сабагента.
- **10 кураторских ролей работают сразу из коробки:** готовые инженерные, security- и testing-роли уже лежат в `agents/`, поэтому плагин работает сразу без клонирования апстрима.
- **Слэш-команда `/agency-sync`:** просмотр дивизионов и агентов, добавление/удаление ролей, предпросмотр изменений и обновление прямо из чата.
- **Кроссплатформенный CLI без зависимостей:** `sync.py` (только stdlib Python 3.11+) с обёртками `sync.sh` (macOS / Linux) и `sync.ps1` (Windows PowerShell 5.1+); использует `mise`, если он установлен, и корректно откатывается на системный Python.
- **Профили инструментов и автомаппинг:** профили `audit` / `full`, явные списки `tools`, маппинг инструментов Claude Code → Antigravity из frontmatter и эвристика по роли/дивизиону.
- **Безопасная синхронизация в проект:** `--scope project` и `--path` пишут маркер принадлежности и удаляют только устаревшие файлы `agency-agents`, не трогая ваши собственные `.agents/agents/*.md`.
- **Атомарное обновление `agents.json`:** конфиг перезаписывается только после полной валидации всех выбранных записей (наличие файла, корректность ID, отсутствие дубликатов и коллизий со встроенными сабагентами).

## Установка

### Рекомендуемый способ: Antigravity CLI

Установка напрямую из GitHub одной командой (работает на macOS, Linux и Windows):

```bash
agy plugin install https://github.com/Vnuchoke/antigravity-agency-agents
```

Или внутри интерактивной сессии `agy`:

```text
/plugin install https://github.com/Vnuchoke/antigravity-agency-agents
```

Управление плагином: `agy plugin list`, `agy plugin enable agency-agents`, `agy plugin disable agency-agents`, `agy plugin uninstall agency-agents`.

### Альтернативные способы

#### Ручной `git clone`

```bash
# macOS / Linux
git clone https://github.com/Vnuchoke/antigravity-agency-agents.git ~/.gemini/config/plugins/agency-agents
```

```powershell
# Windows (PowerShell)
git clone https://github.com/Vnuchoke/antigravity-agency-agents.git "$env:USERPROFILE\.gemini\config\plugins\agency-agents"
```

#### Скачать ZIP (без `git` и Python для стартового набора)

Поскольку 10 стартовых сабагентов уже закоммичены в `agents/`, можно скачать архив (**Code → Download ZIP**) с GitHub и распаковать его в:

- **macOS / Linux:** `~/.gemini/config/plugins/agency-agents`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\agency-agents`

#### Локально для одного проекта (workspace-level)

Разместите папку плагина (или подключите как git submodule) по пути `.agents/plugins/agency-agents/` в корне репозитория — плагин будет активен только в этом проекте.

#### Произвольная папка через `plugins.json`

Склонируйте репозиторий в любую папку (например, `~/dev/antigravity-agency-agents`) и подключите его в `~/.gemini/config/plugins.json` (глобально) или `.agents/plugins.json` (для проекта):

```json
{
  "entries": [
    {
      "path": "~/dev",
      "include_only": ["antigravity-agency-agents"]
    }
  ]
}
```

Antigravity автоматически обнаруживает глобальные плагины. Если новые или обновлённые сабагенты не появились в кэше интерфейса сразу, обновите окно или перезапустите Antigravity App.

> **Ручной `git clone` апстрима не требуется:** 10 стартовых сабагентов работают на 100% оффлайн сразу после установки. При первом вызове `--list`, `--add` или `--update` скрипт `sync.py` сам подкачивает только `divisions.json` и 18 папок дивизионов (~4 МБ вместо ~70 МБ с `integrations/`) в `~/.agency-agents` через sparse `git clone` — а если `git` не установлен, автоматически использует скачивание ZIP-архива GitHub на встроенном stdlib Python. Для строгого оффлайн-режима используйте `--no-fetch`.

## Стартовый набор (10 ролей)

| ID сабагента | Источник | Профиль |
| --- | --- | --- |
| `engineering-code-reviewer` | `engineering/engineering-code-reviewer.md` | `audit` |
| `engineering-codebase-onboarding-engineer` | `engineering/engineering-codebase-onboarding-engineer.md` | `audit` |
| `engineering-software-architect` | `engineering/engineering-software-architect.md` | `audit` |
| `security-appsec-engineer` | `security/security-appsec-engineer.md` | `audit` |
| `engineering-backend-architect` | `engineering/engineering-backend-architect.md` | `full` |
| `engineering-database-optimizer` | `engineering/engineering-database-optimizer.md` | `full` |
| `engineering-devops-automator` | `engineering/engineering-devops-automator.md` | `full` |
| `engineering-sre` | `engineering/engineering-sre.md` | `full` |
| `engineering-technical-writer` | `engineering/engineering-technical-writer.md` | `full` |
| `testing-performance-benchmarker` | `testing/testing-performance-benchmarker.md` | `full` |

Имена файлов и поле `name` во frontmatter совпадают с исходным именем файла с префиксом дивизиона (без префикса `agency-`). Коллизии со встроенными сабагентами (`self`, `research`, `browser`, `image-generator`) отклоняются.

## Использование

### Боковая панель (`Agency Agents`)

1. Откройте любой чат в Antigravity App.
2. Нажмите **`+`** в правой боковой панели и выберите **Agency Agents**.
3. На вкладке **Активные** переключайте профили `audit`/`full`, прикрепляйте сабагента к следующему сообщению, открывайте его `.md`-файл или удаляйте роль.
4. На вкладке **Каталог** ищите и фильтруйте роли по 18 дивизионам (или скачайте каталог ~4 МБ при первом запуске) и добавляйте их в один клик.

### Слэш-команда (`/agency-sync`)

Введите `/agency-sync` прямо в чате:

```text
/agency-sync
/agency-sync list divisions
/agency-sync list agents
/agency-sync add engineering-frontend-developer --profile full
/agency-sync remove engineering-technical-writer
/agency-sync dry-run --division security
```

### CLI синхронизации (`sync.sh` / `sync.ps1`)

Запускайте из папки плагина через `./sync.sh` (macOS / Linux) или `.\sync.ps1` (Windows PowerShell):

```bash
# macOS / Linux
cd ~/.gemini/config/plugins/agency-agents
./sync.sh --update
./sync.sh --dry-run
./sync.sh --list divisions
./sync.sh --list agents
./sync.sh --add engineering/engineering-frontend-developer.md --profile full
./sync.sh --remove engineering-frontend-developer
```

```powershell
# Windows (PowerShell)
Set-Location "$env:USERPROFILE\.gemini\config\plugins\agency-agents"
.\sync.ps1 --update
.\sync.ps1 --dry-run
.\sync.ps1 --list divisions
.\sync.ps1 --list agents
.\sync.ps1 --add engineering/engineering-frontend-developer.md --profile full
.\sync.ps1 --remove engineering-frontend-developer
```

Флаги выбора (`--division`, `--agent`, `--agents-file`, `--all`, `--sync-from-opencode`) объединяются по правилу union. Для глобального `user`-скоупа без `--path`, `--no-save` и `--dry-run` итоговый список сохраняется в `agents.json` после успешной валидации.

### Справка по флагам

| Флаг | Описание |
| --- | --- |
| *(без флагов выбора)* | Синхронизировать `agents.json` в `agents/<stem>.md` и удалить устаревшие `.md`. |
| `--list [divisions\|agents]` | Показать дивизионы (по умолчанию) или всех агентов из `source_repo`. |
| `--add ID_OR_PATH` | Добавить агента(ов) по пути, stem, slug или legacy `agency-<slug>` (повторяемый или CSV). |
| `--remove ID_OR_PATH` | Удалить агента(ов) по пути, stem, slug или legacy `agency-<slug>` (повторяемый или CSV). |
| `--profile {audit,full}` | Назначить профиль инструментов при `--add` или флагах выбора (без флага — автоопределение). |
| `--division DIV` | Выбрать всех агентов указанных дивизионов (повторяемый или CSV). |
| `--agent ID_OR_PATH` | Выбрать конкретных агентов (повторяемый или CSV). |
| `--agents-file PATH` | Выбрать агентов из текстового файла (`#` комментарии, CSV) или JSON (`list` или `{"agents": [...]}`). |
| `--all` | Выбрать всех агентов во всех дивизионах `source_repo`. |
| `--sync-from-opencode [DIR]` | Выбрать агентов, совпадающих по `*.md` stem в каталоге OpenCode. |
| `--scope {user,project}` | `user` (по умолчанию) пишет в `agents/` плагина; `project` — в `<project-dir>/.agents/agents/` без изменения `agents.json` и без удаления кастомных файлов. |
| `--project-dir DIR` | Корень проекта для `--scope project` (по умолчанию: текущий каталог). |
| `--path DIR` | Произвольная целевая папка (не меняет `agents.json` и не удаляет кастомные файлы). |
| `--config PATH` | Использовать другой файл конфигурации вместо `agents.json`. |
| `--source-repo DIR` | Переопределить `source_repo` из `agents.json`. |
| `--update` | Обновить `source_repo` из апстрима перед выводом списка или синхронизацией (или скачать, если отсутствует). |
| `--no-fetch` | Не скачивать и не клонировать `source_repo` автоматически при его отсутствии. |
| `--no-save` | Не сохранять изменения выбора и `--add`/`--remove` в `agents.json`. |
| `--dry-run` | Показать планируемые изменения без записи на диск. |
| `--clean-skills` | Opt-in: удалить дублирующиеся скиллы в `skills_dir`, совпадающие с синхронизированными агентами. |
| `--clean-all-agency-skills` | Opt-in: удалить все скиллы в `skills_dir`, у которых frontmatter `name` начинается с `agency-`. |

## Профили инструментов и автомаппинг

- **`audit`**: `read_file`, `run_command`, `manage_task`, `search_web`, `send_message` (ориентирован на аудит и ревью; учтите, что `run_command` работает в песочнице воркспейса, а не в строгом read-only).
- **`full`**: `read_file`, `edit_file`, `write_file`, `run_command`, `manage_task`, `search_web`, `send_message`.

Приоритет разрешения:
1. Явный список `"tools"` в записи `agents.json`.
2. Явный `"profile"` (`audit` или `full`).
3. Маппинг upstream frontmatter `tools:` (`Read`/`Glob`/`Grep`/`LS` → `read_file`, `Edit`/`MultiEdit` → `edit_file`, `Write` → `write_file`, `Bash` → `run_command` + `manage_task`, `WebSearch`/`WebFetch` → `search_web`, всегда + `send_message`).
4. Эвристика по дивизиону/роли (`audit` для `academic`/`research` или имён с `audit`, `auditor`, `review`, `reviewer`, `architect`, `security-audit`; иначе `full`).

## Очистка дублирующихся скиллов (opt-in)

По умолчанию `sync.py` **никогда** ничего не удаляет в `~/.gemini/config/skills/`. Для явной очистки сначала проверьте план через `--dry-run`:

```bash
./sync.sh --clean-skills --dry-run
./sync.sh --clean-skills
./sync.sh --clean-all-agency-skills
```

## Разработка и тестирование

```bash
npm ci
npm run typecheck
npm run build
python -m py_compile sync.py
python -m unittest discover -s tests -v
```

`scripts/build.mjs` собирает:

- `src/server.ts` → `dist/server.mjs` (Node.js ESM MCP-сервер)
- `src/ui/app.ts` + `src/ui/styles.css` + `src/ui/index.html` → `dist/app.html` (один самодостаточный HTML-файл для CSP iframe MCP App)

`tests/test_sync.py` проверяет парсинг frontmatter, разрешение идентификаторов, маппинг инструментов, рендер пустого `tools: []`, защиту от коллизий с built-in, атомарность сохранения `agents.json` при ошибках, безопасный prune в `--scope project`/`--path`, авто-подкачку/ZIP-распаковку, целостность MCP-бандлов и манифестов.

## Атрибуция и лицензия

- Промпты ролей в `agents/` синхронизируются из [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) (лицензия MIT, Copyright (c) 2025 AgentLand Contributors).
- Плагин, CLI синхронизации, тесты и документация распространяются под лицензией [MIT](LICENSE).
