# EmbeddedTools

Инструменты для разработки встраиваемого ПО.

## Инструменты

- [ePWM](https://disonaxixxiv.github.io/EmbeddedTools/epwm/) — временные диаграммы и взаимный сдвиг таймеров ePWM по значениям `TBCTR`, `TBSTS.CTRDIR` и `TBPRD`.
- [Таблица прерываний](https://disonaxixxiv.github.io/EmbeddedTools/interrupts/) — распределение прерываний по группам и каналам PIE для F2837xD.
- [Ряд Фурье](https://disonaxixxiv.github.io/EmbeddedTools/fourier/) — анализ гармоник сигнала из CSV и восстановление по выбранным гармоникам.
- [ШИМ и ток](https://disonaxixxiv.github.io/EmbeddedTools/pwm-current/) — уставки CMPA, импульсы инвертора и пульсации фазных токов для трёхфазной RL-нагрузки.

## Локальный запуск

Запустите `python -m http.server 8000` из корня репозитория и откройте
<http://localhost:8000/>. Устанавливать зависимости не требуется.
