---
type: company
id: mstrmnd
name: MSTRMND
brandId: mstrmnd
missionSummary: MSTRMND is an AI coherence layer for owner-operated businesses. It gives them shared business context, agents with defined roles and limits, and governance that keeps humans in charge of key decisions.
systemsMapRefs: []
positioningRef: "https://mstrmnd.ai"
goals:
  - Run MSTRMND itself on MSTRMND rails (Operator Zero dogfood)
  - Turn the paid audit into the front door for founder setups
constraints:
  - Keep providers replaceable (AI Gateway, echo for tests)
  - Humans approve anything outbound, spending, or irreversible
  - Postgres + eve + AI Gateway runtime boundaries per docs/MASTER.md
activeProjects:
  - id: operator-zero
    summary: Operator Zero, which runs MSTRMND's own operations through mstrmnd-core
  - id: mstrmnd-os
    summary: MSTRMND OS web runtime (eve agent, Third-Mind memory, Board)
  - id: mstrmnd-alliance
    summary: Alliance mobile client on the same workspace and JWT
activeClients: []
---

# Company

Operator Zero dogfood pack for MSTRMND (issue #93). It contains only public company context, with no client data or credentials.
