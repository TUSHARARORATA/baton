# Baton privacy policy

Last updated: 22 December 2026

Baton is a Forge app for Jira, built by an independent developer.

## What Baton reads
When it runs, Baton reads the Jira issue it is working on: summary, description, comments, issue links and remote links. It uses the permissions you grant at install time (read and write Jira work, read Jira users, app storage).

## What Baton stores
For each reassigned issue, Baton keeps a short handover history in Forge app storage: the time, the previous and new assignee's display names, and the health score. Only the last 20 handovers per issue are kept. This storage is hosted by Atlassian inside the Forge platform.

## What Baton writes
When an issue is reassigned and has discussion, Baton posts one comment on that issue with the handover brief.

## What Baton does not do
- It sends no data outside Atlassian. There are no external servers, no analytics and no tracking.
- It does not sell or share any data.
- The brief itself is built from rules over the issue's own content, not by an AI model. If you use the Baton agent in Rovo chat, Rovo (Atlassian's AI, running inside Atlassian) writes the chat reply from what Baton returns.

## Removing data
Uninstalling Baton from your site removes its Forge app storage. Comments it posted stay on the issues like any other comment and can be deleted in Jira.

## Contact
Questions or requests: open an issue at https://github.com/TUSHARARORATA/baton/issues
