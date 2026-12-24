# Private accounts and model library

## Sub-features

Sign-in, registration and recovery, create, rename and delete with confirmation; ordinary account separation.

## How to get to it (user POV)

From the hosted landing page choose **Sign in**; use the model library to open, create or delete a model.

## Driving it with Chromium, Next and Postgres

Use hosted #39/#40/#41. Follow UI actions through the fixture identity provider, assert library contents and model revision, and close/reopen with a fresh session.

## Gotchas

Provider credentials and email delivery are simulated. Do not use any real account or production database.
