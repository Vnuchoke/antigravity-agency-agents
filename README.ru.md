# Agency Agents для Antigravity

**Язык:** [English](README.md) · **Русский**

Плагин для Google Antigravity, который упаковывает выбранные роли из [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) в **нативные сабагенты Antigravity** (`agents/*.md`) — без раздувания контекста от установки 284+ ролей как скиллов — с интерактивным MCP App (`aux_pane` + полностраничный `global`), MCP-инструментами/ресурсами/промптами для модели, приватной локальной аналитикой использования, кроссплатформенным CLI синхронизации (без зависимостей) и слэш-командой `/agency-sync`.

## Возможности

- **Панель Agency Agents (`aux_pane` и полностраничный `global` MCP App):**
  - **Вкладка «Активные»:** поиск, фильтры по дивизиону и профилю, сортировка (`name`/`division`/`size`/`usage`), переключение `readonly`/`audit`/`full` или **Редактор инструментов и настроек**, **Панель предпросмотра** (обзор, предупреждения совместимости, Markdown-промпт, **Редактор оверлеев** и diff с апстримом), **+ В чат** (одна роль или массовое **Прикрепить сквад**), **Запустить в новом чате**, **Копировать промпт**, 6-секундный **Undo Toast** и локальные метрики использования (`Used N×`, `Unused 30d`)
  - **Вкладка «Каталог»:** поиск по названиям, дивизионам, описаниям, телу промпта и сервисам среди 18 дивизионов и 284+ ролей, фильтры `Скрыть активные`/`Только активные`/`Избранное ★`, массовое добавление/удаление, цветовые акценты дивизионов, `emoji`/`vibe` и плавная догрузка
  - **Вкладка «Пакеты и рекомендации»:** блок **Рекомендуемые для этого репозитория** (автоанализ стека) + установка **Сквад-паков** в один клик (5 встроенных компактных наборов + 4 апстримных NEXUS-ранбука из `strategy/runbooks.json`)
  - **Шапка панели:** живой **Индикатор бюджета контекста** (предупреждает при >15 активных ролях или >3 000 токенах описаний), **переключатель области Глобально / Проект** (с инициализацией `.agents/agency-agents.json`), модальное окно **Предпросмотр diff перед обновлением** и сохраняемый переключатель языка **EN | RU** + темы Antigravity
- **Нативные сабагенты Antigravity (а не 284+ скиллов):** в контекст основного агента попадают только короткие `name` и `description`, а полные промпты загружаются внутри делегированного сабагента с поддержкой `disallowedTools`, `skills` и компактного блока **Antigravity Runtime Notes**.
- **MCP-интерфейс для модели:** read-only инструменты (`open_agency_agents`, `get_panel_state`, `browse_catalog`, `get_agent_details`, `recommend_agents`, `list_packs`), MCP Resources (`agency://agents/*`, `agency://catalog/*`, `agency://packs`) и MCP Prompts (`pr-review-squad`, `security-audit`, `architecture-adr`, `onboard-codebase`).
- **10 кураторских ролей работают сразу из коробки:** готовые инженерные, security- и testing-роли уже закоммичены в `agents/`, поэтому плагин работает сразу оффлайн без клонирования апстрима.
- **Сохраняемые оверлеи и проектные манифесты:** добавляйте локальные правила в `overlays/_global.md` или `overlays/<id>.md` (встраиваются в раздел `## Local Project Conventions` и переживают `--update`), а командные наборы храните в `.agents/agency-agents.json` (с поддержкой `"extends": "global"`).
- **Приватная локальная телеметрия (`hooks.json`):** лёгкий `PostToolUse`-хук (`dist/usage-hook.mjs`) локально учитывает вызовы `invoke_subagent`, время последнего запуска и совместные пары в `${PLUGIN_DATA}` (или `.data/`) — без сети и без PII.
- **Защита от перезаписи и кроссплатформенный CLI:** `sync.py` (только stdlib Python 3.11+) с обёртками `sync.sh` (macOS/Linux) и `sync.ps1` (Windows PowerShell 5.1+), атомарной записью, файловой блокировкой, SHA-256 маркерами, `--status`/`--diff`/`--check-update`, `--compact`, пиннингом `--ref` и кэшированием ETag.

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

Поскольку 10 стартовых сабагентов и собранные бандлы `dist/` уже закоммичены, можно скачать архив (**Code → Download ZIP**) с GitHub и распаковать его в:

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

Antigravity автоматически обнаруживает глобальные плагины. Если новые или обновлённые сабагенты не появились в кэше интерфейса сразу, перезагрузите Customizations или перезапустите Antigravity App.

> **Ручной `git clone` апстрима не требуется:** 10 стартовых сабагентов работают на 100% оффлайн сразу после установки. При вызове `--list`, `--add`, `--pack` или `--update` скрипт `sync.py` сам подкачивает `divisions.json`, `tools.json`, `strategy/` и 18 папок дивизионов (~4,2 МБ вместо ~70 МБ с `integrations/`) в `~/.agency-agents` через sparse `git clone` — либо скачивает ZIP-архив GitHub через stdlib Python (с ETag/`If-None-Match` и ретраями), если `git` недоступен. Поддерживаются стандартные переменные прокси (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`); для строгого оффлайн-режима используйте `--no-fetch`, а для зеркал или фиксации ревизии — ключи `source_repo_url`, `source_archive_url` и `upstream_ref` в `agents.json`.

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

Имена файлов и поле `name` во frontmatter совпадают с исходным именем файла без префикса `agency-`. Регистронезависимые коллизии со встроенными сабагентами (`self`, `research`, `browser`, `image-generator`), небезопасные символы и зарезервированные имена отклоняются.

## Использование

### Панель MCP App (`Agency Agents`)

1. Откройте **Agency Agents** из правой боковой панели (`+` → **Agency Agents**) или полностраничного пункта в сайдбаре.
2. **Вкладка «Активные»:** фильтруйте и сортируйте роли, нажимайте на бейдж профиля или **Инструменты** для настройки `readonly`/`audit`/`full`/`custom`, модели и режима `compact`, открывайте **Предпросмотр** для чтения промпта или редактирования `overlays/<id>.md`, либо выбирайте несколько ролей для массовых действий и **Прикрепить сквад**.
3. **Вкладка «Каталог»:** ищите по 284+ ролям во всех 18 дивизионах, добавляйте роли в избранное, просматривайте предупреждения совместимости и устанавливайте в один клик.
4. **Вкладка «Пакеты»:** ставьте роли, рекомендованные под стек текущего репозитория, либо разворачивайте готовые сквад-паки и апстримные NEXUS-ранбуки.

### Слэш-команда (`/agency-sync`)

Введите `/agency-sync` прямо в чате (read-only запросы автоматически используют MCP-инструменты плагина без запуска оболочки):

```text
/agency-sync
/agency-sync status
/agency-sync recommend
/agency-sync list packs
/agency-sync pack pr-review-squad
/agency-sync add engineering-frontend-developer --profile full
/agency-sync set-profile engineering-code-reviewer readonly
/agency-sync diff
```

### CLI синхронизации (`sync.sh` / `sync.ps1`)

Запускайте из папки плагина через `./sync.sh` (macOS / Linux) или `.\sync.ps1` (Windows PowerShell):

```bash
# macOS / Linux
cd ~/.gemini/config/plugins/agency-agents
./sync.sh --status
./sync.sh --check-update
./sync.sh --recommend /path/to/repo
./sync.sh --list packs
./sync.sh --pack pr-review-squad --dry-run
./sync.sh --add engineering-frontend-developer --profile full
./sync.sh --set-profile engineering-code-reviewer readonly
./sync.sh --update --diff
```

```powershell
# Windows (PowerShell)
Set-Location "$env:USERPROFILE\.gemini\config\plugins\agency-agents"
.\sync.ps1 --status
.\sync.ps1 --check-update
.\sync.ps1 --recommend .
.\sync.ps1 --list packs
.\sync.ps1 --pack pr-review-squad --dry-run
.\sync.ps1 --add engineering-frontend-developer --profile full
.\sync.ps1 --set-profile engineering-code-reviewer readonly
.\sync.ps1 --update --diff
```

Флаги выбора (`--division`, `--agent`, `--agents-file`, `--pack`/`--runbook`, `--all`, `--sync-from-opencode`) объединяются по правилу union. Для глобального `user`-скоупа без `--path`, `--no-save` и `--dry-run` итоговый список атомарно сохраняется в `agents.json` после успешной валидации.

### Справка по флагам

| Флаг | Описание |
| --- | --- |
| *(без флагов выбора)* | Синхронизировать `agents.json` в `agents/<stem>.md` и удалить устаревшие управляемые `.md`. |
| `--list [divisions\|agents\|packs]` | Показать дивизионы (по умолчанию), всех агентов каталога или встроенные + апстримные пакеты. |
| `--status` | Показать активные роли, дрейф с апстримом, локальные правки, оверлеи и бюджет контекста. |
| `--diff` | Показать unified diff планируемых изменений `agents/*.md` без записи на диск. |
| `--check-update` | Проверить наличие обновлений в апстриме без изменения локального кэша. |
| `--recommend [DIR]` | Просканировать маркеры стека репозитория и предложить подходящие роли из каталога. |
| `--add ID_OR_PATH` | Добавить агента(ов) по пути, stem, slug или legacy `agency-<slug>` (повторяемый или CSV). |
| `--remove ID_OR_PATH` | Удалить агента(ов) по пути, stem, slug или legacy `agency-<slug>` (повторяемый или CSV). |
| `--set-profile ID PROFILE` | Переключить профиль активного агента (`readonly`, `audit`, `full` или кастомный профиль). |
| `--force-profile` | Разрешить `--set-profile` / `--profile` перезаписать явный список `tools`. |
| `--profile PROFILE` | Назначить профиль инструментов при `--add` или флагах выбора (проверяется по ключам `profiles`). |
| `--pack SLUG` / `--runbook SLUG` | Выбрать роли из встроенного сквад-пака или апстримного ранбука `strategy/runbooks.json`. |
| `--division DIV` | Выбрать всех агентов указанных дивизионов (повторяемый или CSV). |
| `--agent ID_OR_PATH` | Выбрать конкретных агентов (повторяемый или CSV). |
| `--agents-file PATH` | Выбрать агентов из текстового файла (`#` комментарии, CSV) или JSON (`list` или `{"agents": [...]}`). |
| `--all` | Выбрать всех агентов во всех дивизионах `source_repo`. |
| `--sync-from-opencode [DIR]` | Выбрать агентов, совпадающих по `*.md` stem в каталоге OpenCode. |
| `--compact` | Сжать повторяющийся шаблонный текст и объёмные учебные примеры кода при рендере. |
| `--no-adapter` | Не добавлять секцию `## Antigravity Runtime Notes` в генерируемые промпты. |
| `--ref REF` | Зафиксировать ветку, тег или SHA коммита апстрима при скачивании/обновлении. |
| `--force` | Перезаписать вручную изменённые `agents/*.md`, у которых изменился `rendered_sha256`. |
| `--scope {user,project}` | `user` (по умолчанию) пишет в `agents/` плагина; `project` использует `<project-dir>/.agents/agency-agents.json` (поддерживает `"extends": "global"`) и пишет в `<project-dir>/.agents/agents/`. |
| `--project-dir DIR` | Корень проекта для `--scope project` (по умолчанию: текущий каталог). |
| `--path DIR` | Произвольная целевая папка (не меняет `agents.json` и не удаляет неуправляемые файлы). |
| `--config PATH` | Использовать другой файл конфигурации (по умолчанию пишет в `<config-dir>/agents/`). |
| `--source-repo DIR` | Переопределить `source_repo` из `agents.json`. |
| `--update` | Обновить `source_repo` из апстрима перед выводом списка или синхронизацией (или скачать, если отсутствует). |
| `--no-fetch` | Не скачивать и не клонировать `source_repo` автоматически при его отсутствии. |
| `--no-save` | Не сохранять изменения выбора и `--add`/`--remove` в конфиг. |
| `--dry-run` | Показать планируемые изменения без записи на диск. |
| `--json` | Выводить структурированный JSON для `--list`, `--status`, `--diff`, `--check-update` и `--recommend`. |
| `--state-json` / `--catalog-json` | Вывести машиночитаемый JSON состояния панели или каталога. |
| `--prune-unmanaged-stems` | Opt-in: разрешить удаление неуправляемых `.md` без маркера, чей stem совпадает с апстримом. |
| `--clean-skills` | Opt-in: удалить дублирующиеся скиллы в `skills_dir`, совпадающие с синхронизированными агентами. |
| `--clean-all-agency-skills` | Opt-in: удалить все скиллы в `skills_dir`, у которых frontmatter `name` начинается с `agency-`. |

## Профили инструментов, frontmatter и автомаппинг

- **`readonly`**: `tools: [read_file, search_web, send_message]`, `disallowedTools: [edit_file, write_file, run_command]` (строгий read-only режим).
- **`audit`**: `tools: [read_file, run_command, manage_task, search_web, send_message]`, `disallowedTools: [edit_file, write_file]` (ревью и анализ с запуском команд в песочнице).
- **`full`**: `tools: [read_file, edit_file, write_file, run_command, manage_task, search_web, send_message]`, `disallowedTools: []`.

Отдельные записи в `agents.json` (или `.agents/agency-agents.json`) также поддерживают поля `disallowedTools`, `skills`, `model`, `commandExecutionPolicy` и `compact`.

Приоритет разрешения:
1. Явный список `"tools"` в записи конфига.
2. Явный `"profile"` (`readonly`, `audit`, `full` или кастомный профиль из `profiles`).
3. Маппинг upstream frontmatter `tools:`:
   - `Read` / `Glob` / `Grep` / `LS` / `NotebookRead` → `read_file`
   - `Edit` / `MultiEdit` / `NotebookEdit` → `edit_file`
   - `Write` → `write_file`
   - `Bash` → `run_command`, `manage_task`
   - `WebSearch` / `WebFetch` → `search_web`
   - `Agent` / `Task` → `invoke_subagent`
   - Всегда добавляется `send_message`.
4. Эвристика по дивизиону/роли (`audit` для `academic`/`research` или имён с `audit`, `auditor`, `review`, `reviewer`, `security-audit`; иначе `full` — прикладные `architect`-роли по умолчанию получают `full`, если не задан `audit`).

## Оверлеи промптов и приоритет проекта

- **Сохраняемые оверлеи:** создайте `overlays/_global.md` (для всех ролей) или `overlays/<agent-id>.md` (либо `.agents/agency-overlays/` в проектном скоупе), чтобы добавить проектные правила в секцию `## Local Project Conventions`. Оверлеи сохраняются после `--update` и редактируются прямо в панели предпросмотра.
- **Приоритет воркспейса:** по правилам загрузки Antigravity проектные файлы `.agents/agents/<id>.md` перекрывают глобальных сабагентов плагина с тем же именем.

## MCP-сервер и локальная телеметрия

- **Read-only инструменты (модель + UI):** `open_agency_agents`, `get_panel_state`, `browse_catalog`, `get_agent_details`, `recommend_agents`, `list_packs`.
- **Мутирующие инструменты (только UI):** `add_agent`, `remove_agent`, `set_agent_profile`, `set_agent_config`, `bulk_update_agents`, `install_pack`, `sync_agents`, `fetch_catalog`, `preview_update_diff`, `save_agent_overlay`, `toggle_favorite`, `set_ui_preferences`, `init_workspace_manifest`.
- **MCP Resources:** `agency://agents/active`, `agency://agents/{id}`, `agency://catalog/divisions`, `agency://catalog/{division}/{stem}`, `agency://packs`.
- **MCP Prompts:** `pr-review-squad`, `security-audit`, `architecture-adr`, `onboard-codebase`.
- **Локальный хук телеметрии (`hooks.json`):** запускает `node dist/usage-hook.mjs` на `PostToolUse` для `invoke_subagent` и сохраняет локальные счётчики, `lastUsedAt` и пары вызовов в `${PLUGIN_DATA}/usage.json` (или `.data/usage.json`). При любой ошибке тихо пропускает выполнение и ничего не отправляет наружу.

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
npm test
npm run build
python -m py_compile sync.py
python -m unittest discover -s tests -v
agy plugin validate .
```

`scripts/build.mjs` собирает:

- `src/server.ts` → `dist/server.mjs` (минифицированный Node.js ESM MCP-сервер)
- `src/usage-hook.ts` → `dist/usage-hook.mjs` (минифицированный `PostToolUse`-хук локальной аналитики)
- `src/ui/app.ts` + `src/ui/styles.css` + `src/ui/index.html` → `dist/app.html` (единый самодостаточный HTML-документ для CSP iframe MCP App)

Наборы тестов:

- `tests/test_sync.py` (Python): парсинг frontmatter, валидация ID, профили `readonly`/`audit`/`full`, `disallowedTools`/`skills`, пакеты, рекомендации, оверлеи, SHA-256 защита локальных правок, атомарная запись, защита ZIP и целостность репозитория.
- `tests/ts/*.test.ts` (Node): безопасность менеджера, сериализация мьютексом, паритет парсера/инструментов, рекомендатель, пакеты, оверлеи, интеграция MCP-сервера и хук аналитики.
- `tests/ui/*.test.ts` (Node): определение локали, `toFileUri`, XSS/Markdown-санитизация, защита от гонок запросов, приоритет баннеров и защита кастомных профилей.

## Атрибуция и лицензия

- Промпты ролей в `agents/` и ранбуки в `strategy/` синхронизируются из [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) (лицензия MIT, Copyright (c) 2025 AgentLand Contributors).
- Плагин, CLI синхронизации, MCP App, тесты и документация распространяются под лицензией [MIT](LICENSE).
