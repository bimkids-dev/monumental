NIDHE ISRAEL • MONUMENTAL INSCRIPTIONS
GitHub and Render release • 17 December 2026

UPLOAD

1. Extract the outer ZIP. Open the folder containing render.yaml.
2. Upload all files and folders at that level to the root of your existing
   GitHub repository. Keep public/, research/ and tools/ intact. Leave
   public/calendar-source.zip compressed.
3. If the live repository has newer photos or edits in public/grave-media.json,
   keep those changes and follow the photo instructions below. The supplied
   media file contains the empty template used by this release.
4. Commit to the branch connected to Render. If automatic deployment is off,
   deploy the latest commit in Render.
5. Open the deployed homepage and check Search, the A, B and C map tabs,
   a record and its Place a Stone link. A general gift has no selected grave.

RENDER

The original render.yaml is preserved. The service name in that file is
nidhe-israel-test. For the existing static site, keep the repository root
as the working directory, use the build command "echo ready" and publish
the public directory. There are no packages to install.

The existing X-Robots-Tag header requests noindex and nofollow. The link
can be shared directly. For search engine discovery, remove that rule
from the blueprint and check the deployed service's header settings.

WEBSITE

public/index.html is the version Render serves. The root index.html is
an identical standalone copy. The latest Jewish Barbados header, 622
archive records, maps, photographs, calendar code, biographies and US$36
memorial feature are embedded. External links and checkout need internet
access. Selected memorials pass a grave reference to the community checkout.
The terms and privacy notices still have draft wording and need the
operator's contact details. Confirm the checkout and order notes with
the community before promoting the donation feature.

SUPPORTING FILES

The public folder includes calendar sources and licences, the Enclosure A
plan and data, data exports for B and C, and the grave media files. Map
exports mirror the embedded data. Editing a JSON export alone does not
change the page. Plots marked as reconstructed or probable are estimates.

CEMETERY_README.txt and MAP_ANALYSIS.txt are the original Enclosure A
technical notes. This release guide supersedes their upload instructions.
The research folder and RESEARCH_NOTES.txt preserve the separate 1806
survey and Swan Street register research. Those sources are retained
for reference and have no separate navigation tab in this release.

PHOTO UPDATES

Use the records and Enclosure A plot keys described in the original
cemetery notes. Place new local photographs under public/graves/, update
public/grave-media.json, then run the following from the project root.

    python3 tools/apply-grave-media.py

The tool updates public/index.html. Copy that file to index.html in the
root to keep the two versions in sync. Commit both pages and any new
media together. Relative photo paths resolve from public/ on Render.
