/**
 * Hosts' answers for a project, read from GitHub's `GET /repos/{owner}/{repo}`
 * and GitLab's `GET /projects/:id?license=true` and cut to the fields a
 * license read takes. The private one keeps the shape GitHub gives a private
 * repository.
 */

export const GITHUB_MIT = {
  full_name: "expressjs/express",
  private: false,
  license: {
    key: "mit",
    name: "MIT License",
    spdx_id: "MIT",
    url: "https://api.github.com/licenses/mit",
    node_id: "MDc6TGljZW5zZTEz",
  },
  visibility: "public",
};

export const GITHUB_PRIVATE_MIT = {
  ...GITHUB_MIT,
  full_name: "acme/billing",
  private: true,
  visibility: "private",
};

export const GITHUB_APACHE = {
  full_name: "apache/kafka",
  private: false,
  license: {
    key: "apache-2.0",
    name: "Apache License 2.0",
    spdx_id: "Apache-2.0",
    url: "https://api.github.com/licenses/apache-2.0",
    node_id: "MDc6TGljZW5zZTI=",
  },
  visibility: "public",
};

export const GITHUB_UNLICENSED = {
  full_name: "octocat/Hello-World",
  private: false,
  license: null,
  visibility: "public",
};

export const GITLAB_MIT = {
  path_with_namespace: "gitlab-org/gitlab-runner",
  visibility: "public",
  license: {
    key: "mit",
    name: "MIT License",
    nickname: null,
    html_url: "https://opensource.org/licenses/MIT",
    source_url: null,
  },
};

export const GITLAB_OTHER = {
  path_with_namespace: "inkscape/inkscape",
  visibility: "public",
  license: { key: "other", name: "Other", nickname: "LICENSE", html_url: null, source_url: null },
};
