# Agent guide

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Everything there applies to
agents too. This file holds only agent-specific instructions.

- **Requirements skill.** Edit `requirements.yaml` with the requirements-yaml
  skill (`.agents/skills/requirements-yaml`). Never write or reword
  `goals`/`non_goals`; the human dictates them. Mark any reason you supply
  with `[?]` until the human confirms it.
- **Collaboration.** The owner prefers short, focused exchanges with one or two
  architectural questions at a time. Put detail in RFCs, not chat. Keep agreed
  decisions unless new evidence warrants revisiting them explicitly.
