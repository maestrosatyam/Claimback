# Accessibility check

Method: axe-core 4.x run in headless Chromium at a 390 px wide viewport on the home screen, a result screen and the Private AI panel, in light and dark colour schemes.

Result: no violations reported on those six pages. This is an automated scan only; it does not replace testing with assistive technology.

Related design choices: a visible focus outline, text no smaller than 0.875 rem, and motion limited to short fades that are disabled under `prefers-reduced-motion`.
