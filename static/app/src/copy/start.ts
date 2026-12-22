export const start = {
  title: 'Change a Jira rule. Prove nothing broke.',
  tagline: 'Rovo suggests. ProofStep proves.',
  lead: 'Compare two versions of an automation rule. We look for a case where they behave differently, and show it to you.',
  check: 'Check a rewrite', samples: 'Try it with sample rules', sampleFile: 'Sample rules',
  shorter: 'Or look for fewer steps', drop: 'Drop your automation export here', choose: 'Choose file', another: 'Choose another file',
  limits: 'JSON, up to 5 MB', how: 'How to export your rules',
  steps: [
    'Go to System > Automation flows. Jira now calls rules "flows".',
    'Select More actions (…), then Export flows. You get one file with all your flows.',
    'Drop it here, or in Check a rewrite, and pick the rule you want.',
  ],
  privacy: 'Nothing is stored. URLs, tokens and headers stay in your browser.',
  admins: 'Only a Jira admin can export and import rules. You can still try the samples or check a rule someone sent you.',
};
