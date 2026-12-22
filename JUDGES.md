# Testing instructions

About one minute to install and two minutes for the main result. You need a Jira Cloud site where you are an admin. Steps 1 to 5 need no data, Rovo or setup.

## Install

1. Open the installation link from our submission, choose your site and install the app. It asks for one permission, `read:jira-work`.
2. In Jira, open **Apps > ProofStep**.

## See the main result

3. Select **Check a rewrite**, then **Load a tempting example**, then **Check**.
   You should see **Not the same** and a case: the project is LUM, the work type is Incident and the priority isn't Highest. The original sets the priority and sends the email. The rewrite does nothing.
4. Select **Load the fixed version**, then **Check**. You should see **Same result**.

## See the second use

5. Select **Back**, then **Try it with sample rules**. You should see 9 rules, 8 of them with fewer steps. Open any rule to see it before and after.

6. On the same screen, look at **Production review** at the bottom: it groups the risks of the whole file. The first one is a rule that hands the text of a customer to an AI agent that may act.
7. Go to **Back**, **Check a rewrite**, check any pair and select **Copy review note** to get the answer as text for a change ticket.

Nothing is written to your site, so there is nothing to undo.

## Use your own rules

8. In Jira, go to **System > Automation flows**, open **More actions (…)** and select **Export flows**.
9. On ProofStep's start page, drop the file. Pick the rules you want, select **Prepare download**, and download the file.
10. Back in **Automation flows**, open **More actions (…)** and select **Import flows**. Imported rules arrive turned off. Turn off the original before you turn on the new one.

An export can contain tokens. ProofStep hides URLs, tokens and headers in your browser and stores nothing.
