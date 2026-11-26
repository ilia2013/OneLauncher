# OneLauncher

Лаунчер Minecraft для Windows и Linux.

- Сборки с любыми версиями игры: Vanilla, Fabric, Quilt
- Моды, модпаки, ресурспаки и шейдеры с Modrinth, карты и модпаки с CurseForge
- Java скачивается автоматически
- Быстрая игра: ник, версия, «Играть»
- Автообновление через GitHub Releases

## Установка

Скачай `OneLauncher-Setup.exe` из [релизов](https://github.com/ilia2013/OneLauncher/releases/latest) и запусти. Права администратора не нужны.

## Разработка

```bash
npm install
npm start
```

Сборка установщика для Windows: `npm run dist:win` на Windows или `./build-win.sh` на Linux.

Данные лаунчера хранятся в `%APPDATA%\.onelauncher` (Windows) и `~/.config/.onelauncher` (Linux).
