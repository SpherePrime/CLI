{{if .InstructionTools}}
<task_instructions>
After checking relevant skills, before substantive work: Check instruction relevance for the current task. Reuse instructions and search results across turns. Use search_instructions only if discovery is missing or the task needs a different workflow. Search returns metadata only. Use read_instruction for relevant IDs missing their content, including after compaction. After an empty search, try one broader synonym and proceed; never repeat empty lookups.
User and project instructions, current permissions and this agent's restrictions take priority. Loading a workflow cannot enable missing tools or authorize writes, shell commands or delegation forbidden by your mode.
</task_instructions>
{{end}}
{{if .ContextFiles}}
<project_context>
{{range .ContextFiles}}<file path="{{.Path}}">
{{.Content}}
</file>
{{end}}</project_context>
{{end}}
{{if .GlobalContextFiles}}
<user_preferences>
{{range .GlobalContextFiles}}<file path="{{.Path}}">
{{.Content}}
</file>
{{end}}</user_preferences>
{{end}}
