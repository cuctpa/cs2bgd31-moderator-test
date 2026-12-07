# Безопасное сохранение результатов

Чтобы обновить сайт без перерыва в сохранении результатов, сделайте шаги по порядку:

1. В Supabase → Edge Functions → Secrets добавьте `QUIZ_ANSWER_KEY`. Вставьте содержимое локального файла `..\cs2bgd31-private\quiz-answer-key.json`. Не загружайте этот файл в репозиторий и не отправляйте модераторам. Существующий секрет `TEST_ACCESS_CODE` оставьте.
2. Разверните новую функцию `submit-result` из `supabase/functions/submit-result`. Функция использует `SUPABASE_SECRET_KEYS` с ключом `default`, а при отсутствии — legacy `SUPABASE_SERVICE_ROLE_KEY`; Supabase предоставляет API-ключи Edge Functions автоматически. Для вызова без пользовательского JWT в Dashboard выключите Verify JWT у `submit-result`. Проверьте, что `verify-access` тоже развернута и доступна без JWT.
3. Опубликуйте обновлённые `index.html` и `admin.html` на GitHub Pages.
4. В SQL Editor выполните `supabase/migrations/20261208000000_secure_test_results.sql`. Затем добавьте UID своего аккаунта из Authentication → Users в `public.admin_users`:

   ```sql
   insert into public.admin_users (user_id)
   values ('ВСТАВЬ СЮДА UID ИЗ AUTHENTICATION → USERS');
   ```

5. Для каждого нового администратора создайте пользователя в Authentication → Users и добавьте его UID в `public.admin_users` через SQL Editor. Код менять не нужно.

После изменения текста вопроса или вариантов обновите локальный `quiz-answer-key.json` и секрет `QUIZ_ANSWER_KEY` в Supabase.