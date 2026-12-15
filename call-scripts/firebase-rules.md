# Правила доступа для раздела прозвонов

15 декабря 2026 года эти правила опубликованы в Cloud Firestore проекта Akademiya. Существующие правила коллекций `users`, `content` и `content/{module}/steps` сохранены без изменений. Рекурсивных правил, разрешающих доступ в обход новых ограничений, в действующем наборе не было.

```js
match /callScripts/{scriptId} {
  allow read: if request.auth != null;
  allow write: if request.auth != null && request.auth.token.email == "apisareva22@gmail.com";
}
match /callScriptDrafts/{scriptId} {
  allow read, write: if request.auth != null && request.auth.token.email == "apisareva22@gmail.com";
}
```

Проверки в Firebase Rules Playground: сотруднику разрешено читать опубликованный сценарий, запрещено читать черновик и записывать опубликованный сценарий; администратору разрешено создавать документы в обеих коллекциях. Симуляции не изменяли документы.

Правила используют существующий способ определения администратора Академии — точное совпадение email в токене аутентификации. Реальная проверка редактора после развёртывания интерфейса выполняется отдельно.
