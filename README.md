# LIF Whois

Whois for LIF domain names: [whois.pub.site](https://whois.pub.site)

Type a name (`my-name`, or `my-name.pub.site`) and see whether it is
available or registered. For a registered name it shows:

- when it was registered or last updated (the time of its block)
- the address that holds it, and its transaction
- its webapp, with a link to its npm / GitHub / GitLab page
- the `package.json` of the webapp and its start file
- the record itself, as JSON

A search is kept in the URL: `https://whois.pub.site/?q=my-name.pub.site`

## Run locally

    npm run serve

Then open http://whois.localhost:1809
