# project-folders

Organize your projects into nested folders, as deep as you like:
Personal › Gaming › EverQuest: Legends, Professional › SCADA › General Ignition.

- **Pane:** `/projects` opens a Projects pane beside the chat. Press a folder to open or close it,
  press an item to select it, then use **+ Folder**, **+ Project**, **Rename**, **Move**, **Link**, **Note** or **Delete**.
- **Commands:** `/projects add Personal > Gaming > EverQuest`, `/projects folder Professional > SCADA`,
  `/projects move Blaise Controller -> Professional > Controls`, `/projects list`.
- **Ask Claude:** "file Blaise Controller under Professional > Controls" works too: the mod gives Claude an
  `organize_projects` tool.

The tree is saved in the plugin's store, so it is kept between sessions on the same machine.
