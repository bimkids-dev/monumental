NIDHE ISRAEL — INTERACTIVE CEMETERY MAP UPDATE
21 October 2026

INSTALL ON THE EXISTING WEBSITE
1. Extract this ZIP.
2. Replace public/index.html in the existing GitHub repository.
3. Copy the other public files and the tools folder into the same relative
   locations. Keep render.yaml and calendar-source.zip as supplied.
4. Commit the update. Render redeploys if auto-deploy is enabled.
5. Open #map on the hosted site, or use Cemetery Map in the main navigation.

The website works without a new build step, dependencies, API keys or a map
service. The map, source-plan image, archive data and scripts are embedded in
index.html. Double-clicking that file also works as an offline copy.

WHAT IS INCLUDED
- 287 clickable outlines, with 190 Shilstone-numbered locations.
- Name/number lookup, zoom, panning, touch controls and deep links.
- Linked archive records and existing Shilstone transcriptions.
- Original plan for comparison; historical condition and position notes.
- Separate fields for grave photographs and newly transcribed epitaphs.
- Existing archive records, images and nine biographies preserved.

FILES
public/index.html: complete updated website.
public/cemetery-plan.svg: clean, scalable vector redraw.
public/cemetery-map-data.json: coordinate and identification audit data.
public/grave-media.json: new photo/epitaph data; initially empty.
public/grave-media-template.json: an example entry (not live data).
public/calendar-source.zip: retained calendar sources and licences.
tools/apply-grave-media.py: embed media updates in index.html.
MAP_ANALYSIS.txt: numbering analysis, limitations and validation.

TO ADD PHOTOGRAPHS OR NEW EPITAPHS
Put images in public/graves/ and add entries to public/grave-media.json, using
record keys such as MI-149 or map keys such as A-149. Follow the structure in
grave-media-template.json, copying only the actual example entry into records
or plots (not the _example wrapper). Include descriptive alt text and credits.
Then run: python3 tools/apply-grave-media.py
Commit the updated index.html, media JSON and photographs together. The script
checks record/map keys and local photo paths before embedding the data. New
transcriptions remain separate from Shilstone's source entry. The coordinate
JSON is an audit copy; changing it alone does not redraw the embedded map.

The separate Nidhe_Israel_Interactive_Map.html download contains the same
complete site, opening directly at the map for convenient review.

The map is a schematic redraw of a historical plan, not a current surveyed
condition report. Full browser/device visual testing remains to be completed;
functional source/DOM checks and the vector layout have been checked.

EARLIER WEBSITE NOTES

NIDHE ISRAEL — WEBSITE UPDATE
20 October 2026

UPDATE THE EXISTING GITHUB REPOSITORY

1. Extract this ZIP.
2. Replace public/index.html in the existing repository with public/index.html
   from this package. Keep it inside the public folder.
3. Keep public/calendar-source.zip and render.yaml in their existing locations.
   The complete package includes both files for convenience.
4. Commit the update. Render redeploys automatically if auto-deploy is enabled.

Images, styles, scripts and historical data are embedded in the HTML. No new
dependencies, build command, API keys or separate image uploads are required.

DESIGN UPDATE

The design follows the selected contemporary archive mockup, with an ivory
background, large serif typography, burgundy links, documentary photography,
and a dark remembrance panel. Responsive layouts are included for narrower
screens. The same visual style extends to search, biographies and other pages.

The Shilstone Collection label and homepage record/page/language statistics
have been removed. The Privacy Policy and Terms of Use contain no email
address or mailto link. Their existing draft status and other wording remain.

All historical records, transcription, biographies, original photographs,
source credits and calendar calculations are retained. Search remains on its
own page, linked immediately after Home in the main navigation.

PACKAGE CONTENTS

public/index.html           Updated website
public/calendar-source.zip Calendar software sources and licences
render.yaml                Existing Render deployment configuration
README.txt                 These update instructions

The calendar source archive is for rebuilding/reference; it is not required
to run the HTML. The calendar software includes Hebcal under GPL version 2.

BIOGRAPHY UPDATE — 20 OCTOBER 2026
David Raphael de Mercado: A Life Rebuilt in Barbados has been added to the Biographies page, with numbered source notes and a link to M.I. 178. The entry includes his family, the 1655 settlement pass, his sugar-mill invention and his cemetery bequest.

Direct route after deployment: #biography-david-raphael-de-mercado

SAMUEL HART BIOGRAPHY — 20 OCTOBER 2026
Samuel Hart (died October 1773) has been added to the Biographies page, with six numbered source notes and a link to M.I. 282.

Direct route after deployment: #biography-samuel-hart
