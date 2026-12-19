# Milestone 3: questions and problems

- Real Claude calls are not tested in CI (no API key here); all AI tests use a mocked provider. Check one notes import and one writing correction by hand after adding your key.
- Google Doc import asks for the extra `drive.readonly` scope at import time. While the consent screen is in Testing, Google shows an "unverified app" warning; that's expected. Paste text works without it.
